import { PGlite } from "@electric-sql/pglite";
import {
  inject,
  JsonLogger,
  Module,
  token,
  VibeFactory,
  type OnModuleInit,
} from "@usevibejs/server";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { expect, it, vi } from "vitest";
import { writeMigrations } from "../test/database.ts";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED, DB_UNAVAILABLE } from "./errors.ts";
import { DB, DbModule, type DbDriver } from "./module.ts";
import { pgliteDriver } from "./pglite.ts";

const NOTES = 'CREATE TABLE "notes" ("id" text PRIMARY KEY);';
const silent = { logger: new JsonLogger({ level: "silent" }) };

it("migrates, answers the health contract, and closes on shutdown", async () => {
  const client = new PGlite();
  const driver = pgliteDriver({ client, migrationsFolder: writeMigrations(NOTES) });
  @Module({ imports: [DbModule.forRoot({ schema: {}, driver })] })
  class AppModule {}
  const app = await VibeFactory.create(AppModule, silent);
  const health = await app.request("/db/health");
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: "ok" });
  await client.query(`insert into notes (id) values ('a')`);
  const rows = await client.query<{ id: string }>(`select id from notes`);
  expect(rows.rows).toEqual([{ id: "a" }]);
  const opened = app.get(DB);
  await app.close();
  await expect(opened.ping(1000)).rejects.toThrow(Error);
});

it("migrates before the app's own start-up code runs", async () => {
  const client = new PGlite();
  let notes: unknown[] | undefined;
  class Notes implements OnModuleInit {
    private readonly opened = inject(DB);
    async onModuleInit(): Promise<void> {
      const db = this.opened.db as PgliteDatabase;
      notes = (await db.execute("select id from notes")).rows;
    }
  }
  const Ready = token<Notes>("Ready");
  @Module({
    // The factory needs a class that injects DB, and is built before the factories of DbModule.
    providers: [
      Notes,
      { provide: Ready, useFactory: (service: Notes) => service, inject: [Notes] },
    ],
  })
  class NotesModule {}
  const driver = pgliteDriver({ client, migrationsFolder: writeMigrations(NOTES) });
  @Module({ imports: [NotesModule, DbModule.forRoot({ schema: {}, driver })] })
  class AppModule {}
  const app = await VibeFactory.create(AppModule, silent);
  expect(notes).toEqual([]);
  await app.close();
});

it("reports an unavailable database", async () => {
  const driver: DbDriver = {
    async open() {
      return {
        db: {},
        async migrate() {},
        async close() {},
        async ping() {
          throw new Error("down");
        },
      };
    },
  };
  @Module({ imports: [DbModule.forRoot({ schema: {}, driver })] })
  class AppModule {}
  const app = await VibeFactory.create(AppModule, silent);
  const health = await app.request("/db/health");
  expect(health.status).toBe(503);
  expect(await health.json()).toMatchObject({ code: DB_UNAVAILABLE });
  await app.close();
});

it("answers 503 when the ping hangs past the timeout", async () => {
  const driver: DbDriver = {
    async open() {
      return {
        db: {},
        async migrate() {},
        async close() {},
        ping: () => new Promise<void>(() => {}),
      };
    },
  };
  @Module({ imports: [DbModule.forRoot({ schema: {}, driver, pingTimeoutMs: 20 })] })
  class AppModule {}
  const app = await VibeFactory.create(AppModule, silent);
  const health = await app.request("/db/health");
  expect(health.status).toBe(503);
  expect(await health.json()).toMatchObject({ code: DB_UNAVAILABLE });
  await app.close();
});

it("fails the start and closes the database when a migration fails", async () => {
  const close = vi.fn<() => Promise<void>>(async () => {
    throw new Error("already closed");
  });
  const cause = new Error("bad sql");
  const driver: DbDriver = {
    async open() {
      return {
        db: {},
        async migrate() {
          throw cause;
        },
        close,
        async ping() {},
      };
    },
  };
  @Module({ imports: [DbModule.forRoot({ schema: {}, driver })] })
  class AppModule {}
  await expect(VibeFactory.create(AppModule, silent)).rejects.toMatchObject({
    cause: { name: "DbError", code: DB_MIGRATION_FAILED, cause },
  });
  expect(close).toHaveBeenCalledOnce();
});

it("rejects a schema or driver that cannot be opened", () => {
  const driver: DbDriver = {
    async open() {
      throw new Error("unused");
    },
  };
  expect(() =>
    DbModule.forRoot({ schema: null as unknown as Record<string, unknown>, driver }),
  ).toThrow(expect.objectContaining({ code: DB_INVALID_CONFIG }));
  expect(() =>
    DbModule.forRoot({ schema: 1 as unknown as Record<string, unknown>, driver }),
  ).toThrow(/schema/);
  expect(() =>
    DbModule.forRoot({ schema: [] as unknown as Record<string, unknown>, driver }),
  ).toThrow(/schema/);
  expect(() => DbModule.forRoot({ schema: {}, driver: undefined as unknown as DbDriver })).toThrow(
    /driver/,
  );
  expect(() => DbModule.forRoot({ schema: {}, driver: null as unknown as DbDriver })).toThrow(
    /driver/,
  );
  expect(() =>
    DbModule.forRoot({ schema: {}, driver: { open: "no" } as unknown as DbDriver }),
  ).toThrow(/driver/);
  for (const pingTimeoutMs of [0, 1.5, -1]) {
    expect(() => DbModule.forRoot({ schema: {}, driver, pingTimeoutMs })).toThrow(/pingTimeoutMs/);
  }
});
