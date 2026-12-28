import { PGlite } from "@electric-sql/pglite";
import {
  inject,
  JsonLogger,
  Module,
  token,
  VibeFactory,
  type App,
  type Class,
  type OnModuleInit,
} from "@usevibejs/server";
import { Test } from "@usevibejs/server/testing";
import { pgTable, text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { expect, it, vi } from "vitest";
import { writeMigrations } from "../test/database.ts";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED, DB_UNAVAILABLE } from "./errors.ts";
import { defineDb, type DbDriver, type DbOptions, type OpenedDatabase } from "./module.ts";
import { pgliteDriver } from "./pglite.ts";

const notes = pgTable("notes", { id: text().primaryKey() });
const schema = { notes };
const NOTES = 'CREATE TABLE "notes" ("id" text PRIMARY KEY);';
const logger = new JsonLogger({ level: "silent" });

/** Starts an app that imports `modules`. */
function start(...modules: Class[]): Promise<App> {
  @Module({ imports: modules })
  class AppModule {}
  return VibeFactory.create(AppModule, { logger });
}

/** A driver whose database does nothing, except for `parts`. */
function fakeDriver(parts: Partial<OpenedDatabase>): DbDriver {
  const nothing = async () => {};
  return async () => ({ db: {}, migrate: nothing, close: nothing, ping: nothing, ...parts });
}

it("opens a typed database, answers the health contract, and closes on shutdown", async () => {
  const client = new PGlite();
  const driver = pgliteDriver({ client, migrationsFolder: writeMigrations(NOTES) });
  const { DB, DbModule } = defineDb({ schema, driver });
  const app = await start(DbModule);
  const health = await app.request("/db/health");
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  const db = app.get(DB);
  await db.insert(notes).values({ id: "a" });
  const found: { id: string }[] = await db.query.notes.findMany();
  expect(found).toEqual([{ id: "a" }]);
  // @ts-expect-error -- the schema has no such table
  expect(db.query.tasks).toBeUndefined();
  await app.close();
  expect(client.closed).toBe(true);
});

it("migrates before the app's own start-up code runs", async () => {
  const driver = pgliteDriver({ memory: true, migrationsFolder: writeMigrations(NOTES) });
  const { DB, DbModule } = defineDb({ schema, driver });
  let found: unknown[] | undefined;
  class Notes implements OnModuleInit {
    private readonly db = inject(DB);
    async onModuleInit(): Promise<void> {
      found = await this.db.select().from(notes);
    }
  }
  const Ready = token<Notes>("Ready");
  @Module({
    // The factory needs a class that injects DB, and is listed before the factory of DB.
    providers: [
      Notes,
      { provide: Ready, useFactory: (service: Notes) => service, inject: [Notes] },
    ],
  })
  class NotesModule {}
  const app = await start(NotesModule, DbModule);
  expect(found).toEqual([]);
  await app.close();
});

it("reads the options of a driver when the app starts", async () => {
  class Config {
    readonly dataDir = "memory://";
  }
  @Module({ global: true, providers: [Config], exports: [Config] })
  class ConfigModule {}
  const driver = pgliteDriver(() => ({
    dataDir: inject(Config).dataDir,
    migrationsFolder: false,
  }));
  const { DB, DbModule } = defineDb({ schema, driver });
  const app = await start(ConfigModule, DbModule);
  expect((await app.get(DB).execute("select 1 as one")).rows).toEqual([{ one: 1 }]);
  await app.close();
});

it("opens nothing when a test replaces the database", async () => {
  const open = vi.fn<DbDriver>();
  const { DB, DbModule } = defineDb({ schema, driver: open });
  const client = new PGlite();
  const app = await Test.createTestingModule({ imports: [DbModule], logger })
    .overrideProvider(DB)
    .useValue(drizzle({ client, schema }))
    .compile();
  expect((await app.request("/db/health")).status).toBe(200);
  await app.close();
  expect(open).not.toHaveBeenCalled();
  expect(client.closed).toBe(false);
  await client.close();
});

it("reports an unavailable database", async () => {
  const ping = async () => {
    throw new Error("down");
  };
  const app = await start(defineDb({ schema, driver: fakeDriver({ ping }) }).DbModule);
  const health = await app.request("/db/health");
  expect(health.status).toBe(503);
  expect(await health.json()).toMatchObject({ code: DB_UNAVAILABLE });
  await app.close();
});

it("answers 503 when the ping hangs past the timeout", async () => {
  const driver = fakeDriver({ ping: () => new Promise<void>(() => {}) });
  const app = await start(defineDb({ schema, driver, pingTimeoutMs: 20 }).DbModule);
  const health = await app.request("/db/health");
  expect(health.status).toBe(503);
  expect(await health.json()).toMatchObject({ code: DB_UNAVAILABLE });
  await app.close();
});

it("fails the start and closes the database when a migration fails", async () => {
  const cause = new Error("bad sql");
  const close = vi.fn<() => Promise<void>>().mockRejectedValue(new Error("already closed"));
  const driver = fakeDriver({ migrate: () => Promise.reject(cause), close });
  await expect(start(defineDb({ schema, driver }).DbModule)).rejects.toMatchObject({
    cause: { name: "DbError", code: DB_MIGRATION_FAILED, cause },
  });
  expect(close).toHaveBeenCalledOnce();
});

it("rejects options that cannot work", () => {
  const driver = fakeDriver({});
  for (const options of [
    { schema: null, driver },
    { schema: 1, driver },
    { schema: [], driver },
    { schema },
    { schema, driver: { open: driver } },
    { schema, driver, pingTimeoutMs: 0 },
    { schema, driver, pingTimeoutMs: 1.5 },
  ]) {
    expect(() => defineDb(options as DbOptions<typeof schema, object>)).toThrow(
      expect.objectContaining({ code: DB_INVALID_CONFIG }),
    );
  }
});
