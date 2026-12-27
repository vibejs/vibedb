import { JsonLogger, Module, VibeFactory, type App } from "@usevibejs/server";
import { Pool } from "pg";
import { expect, it, onTestFinished } from "vitest";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED } from "../src/errors.ts";
import { defineDb } from "../src/module.ts";
import { postgresDriver, type PostgresDriverOptions } from "../src/postgres.ts";
import { createDatabase, writeMigrations } from "./database.ts";

/** Starts a copy of the app. */
function start(options: PostgresDriverOptions): Promise<App> {
  const { DbModule } = defineDb({ schema: {}, driver: postgresDriver(() => options) });
  @Module({ imports: [DbModule] })
  class AppModule {}
  return VibeFactory.create(AppModule, { logger: new JsonLogger({ level: "silent" }) });
}

it("applies each migration once when copies start at the same time", async () => {
  const connectionString = await createDatabase();
  // The sleep keeps the first copy inside the migration while the others start.
  const migrationsFolder = writeMigrations(
    "create table notes (id text primary key); select pg_sleep(0.3);",
    "insert into notes values ('a');",
  );
  const copy = () => start({ connectionString, migrationsFolder });
  const apps = await Promise.all([copy(), copy(), copy()]);
  onTestFinished(async () => {
    await Promise.all(apps.map((app) => app.close()));
  });
  for (const app of apps) expect((await app.request("/db/health")).status).toBe(200);
  const pool = new Pool({ connectionString });
  onTestFinished(() => pool.end());
  const { rows } = await pool.query("select id from notes");
  expect(rows).toEqual([{ id: "a" }]);
});

it("releases the lock when a migration fails", async () => {
  const connectionString = await createDatabase();
  const failing = writeMigrations("select * from missing;");
  await expect(start({ connectionString, migrationsFolder: failing })).rejects.toMatchObject({
    cause: { code: DB_MIGRATION_FAILED },
  });
  const app = await start({ connectionString, migrationsFolder: writeMigrations("select 1;") });
  await app.close();
});

it("names the migration lock when it stays taken", async () => {
  const connectionString = await createDatabase();
  const other = new Pool({ connectionString });
  onTestFinished(() => other.end());
  const holder = await other.connect();
  await holder.query("select pg_advisory_lock($1)", [0x76_69_62_65]);
  const migrationsFolder = writeMigrations(
    "create table settings as select current_setting('lock_timeout') as lock_timeout",
  );
  const options = { connectionString, migrationsFolder, lockTimeoutMs: 100 };
  await expect(start(options)).rejects.toMatchObject({
    cause: {
      code: DB_MIGRATION_FAILED,
      cause: { message: expect.stringContaining("pg_advisory_lock(") },
    },
  });
  holder.release(true);
  const app = await start(options);
  await app.close();
  // The migration itself waits for its locks as long as the server lets it.
  expect((await other.query("select * from settings")).rows).toEqual([{ lock_timeout: "0" }]);
});

it("uses the given pool and closes it on shutdown", async () => {
  const pool = new Pool({ connectionString: await createDatabase() });
  const app = await start({ pool, migrationsFolder: false });
  expect((await app.request("/db/health")).status).toBe(200);
  await app.close();
  expect(pool.ended).toBe(true);
});

it("rejects options that cannot work", async () => {
  const connectionString = "postgres://localhost/app";
  for (const options of [
    { migrationsFolder: false },
    { migrationsFolder: false, connectionString: "   " },
    { connectionString },
    { migrationsFolder: false, connectionString, lockTimeoutMs: 0 },
    { migrationsFolder: false, connectionString, lockTimeoutMs: 1.5 },
  ]) {
    await expect(start(options as PostgresDriverOptions)).rejects.toMatchObject({
      cause: { code: DB_INVALID_CONFIG },
    });
  }
});
