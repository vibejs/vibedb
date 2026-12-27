import { JsonLogger, Module, VibeFactory, type App } from "@usevibejs/server";
import { Pool } from "pg";
import { expect, it, onTestFinished } from "vitest";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED } from "../src/errors.ts";
import { DbModule } from "../src/module.ts";
import { postgresDriver, type PostgresDriverOptions } from "../src/postgres.ts";
import { createDatabase, writeMigrations } from "./database.ts";

/** Starts a copy of the app. */
function start(options: PostgresDriverOptions): Promise<App> {
  @Module({ imports: [DbModule.forRoot({ schema: {}, driver: postgresDriver(options) })] })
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
    code: DB_MIGRATION_FAILED,
  });
  const app = await start({ connectionString, migrationsFolder: writeMigrations("select 1;") });
  await app.close();
});

it("uses the given pool and closes it on shutdown", async () => {
  const pool = new Pool({ connectionString: await createDatabase() });
  const app = await start({ pool });
  expect((await app.request("/db/health")).status).toBe(200);
  await app.close();
  expect(pool.ended).toBe(true);
});

it("rejects a missing connection", () => {
  for (const options of [{}, { connectionString: "   " }]) {
    expect(() => postgresDriver(options)).toThrow(
      expect.objectContaining({ code: DB_INVALID_CONFIG }),
    );
  }
});
