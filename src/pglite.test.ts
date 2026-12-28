import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonLogger } from "@usevibejs/server";
import { expect, it, onTestFinished } from "vitest";
import { writeMigrations } from "../test/database.ts";
import { DB_INVALID_CONFIG } from "./errors.ts";
import { pgliteDriver, type PgliteDriverOptions } from "./pglite.ts";

const lines: string[] = [];
const logger = new JsonLogger({ write: (line) => lines.push(line) });

it("skips migrations when the app says that it has none", async () => {
  const opened = await pgliteDriver({ memory: true, migrationsFolder: false })({}, logger);
  await opened.migrate();
  await opened.ping(1000);
  await opened.close();
  await expect(opened.ping(1000)).rejects.toThrow(Error);
});

it("keeps the data of a dataDir after a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vibedb-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const open = pgliteDriver({ dataDir: join(dir, "data"), migrationsFolder: false });
  const first = await open({}, logger);
  await first.db.execute("create table notes as select 'kept' as text");
  await first.close();
  const second = await open({}, logger);
  const { rows } = await second.db.execute("select text from notes");
  await second.close();
  expect(rows).toEqual([{ text: "kept" }]);
});

it("logs the migrations that it applied", async () => {
  const migrationsFolder = writeMigrations("create table a (id text)", "create table b (id text)");
  const opened = await pgliteDriver({ memory: true, migrationsFolder })({}, logger);
  lines.length = 0;
  await opened.migrate();
  await opened.migrate();
  await opened.close();
  expect(lines.map((line) => JSON.parse(line))).toEqual([
    expect.objectContaining({
      level: "info",
      msg: "migrations applied",
      migrations: ["0000_step", "0001_step"],
    }),
  ]);
});

it("rejects options that do not say where the data or the migrations are", async () => {
  for (const options of [
    { migrationsFolder: false },
    { migrationsFolder: false, dataDir: " " },
    { migrationsFolder: false, memory: false },
    { migrationsFolder: false, dataDir: "data", memory: true },
    { memory: true },
    { memory: true, migrationsFolder: " " },
  ]) {
    await expect(pgliteDriver(options as PgliteDriverOptions)({}, logger)).rejects.toMatchObject({
      code: DB_INVALID_CONFIG,
    });
  }
  // @ts-expect-error -- TypeScript asks for the storage too
  pgliteDriver({ migrationsFolder: "drizzle" });
  // @ts-expect-error -- and for the migrations
  pgliteDriver({ memory: true });
});
