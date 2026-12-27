import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonLogger } from "@usevibejs/server";
import { sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { expect, it } from "vitest";
import { writeMigrations } from "../test/database.ts";
import { DB_INVALID_CONFIG } from "./errors.ts";
import { pgliteDriver, type PgliteDriverOptions } from "./pglite.ts";

const lines: string[] = [];
const logger = new JsonLogger({ write: (line) => lines.push(line) });

it("opens an owned client and skips migrations when the app says that it has none", async () => {
  const opened = await pgliteDriver({ memory: true, migrationsFolder: false }).open({}, logger);
  await opened.migrate();
  await opened.ping(1000);
  await opened.close();
  await expect(opened.ping(1000)).rejects.toThrow(Error);
});

it("keeps the data of a dataDir after a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vibedb-"));
  try {
    const driver = pgliteDriver({ dataDir: join(dir, "data"), migrationsFolder: false });
    const first = await driver.open({}, logger);
    await (first.db as PgliteDatabase).execute(sql`create table notes as select 'kept' as text`);
    await first.close();
    const second = await driver.open({}, logger);
    const { rows } = await (second.db as PgliteDatabase).execute(sql`select text from notes`);
    await second.close();
    expect(rows).toEqual([{ text: "kept" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("logs the migrations that it applied", async () => {
  const migrationsFolder = writeMigrations("create table a (id text)", "create table b (id text)");
  const opened = await pgliteDriver({ memory: true, migrationsFolder }).open({}, logger);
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

it("rejects options that do not say where the data is kept", () => {
  for (const options of [
    {},
    { dataDir: " " },
    { memory: false },
    { dataDir: "data", memory: true },
  ]) {
    expect(() =>
      pgliteDriver({ migrationsFolder: false, ...options } as PgliteDriverOptions),
    ).toThrow(expect.objectContaining({ code: DB_INVALID_CONFIG }));
  }
  // @ts-expect-error -- TypeScript asks for the storage too
  expect(() => pgliteDriver({ migrationsFolder: "drizzle" })).toThrow(/dataDir/);
});

it("rejects a missing migrations folder", () => {
  // @ts-expect-error -- TypeScript asks for the folder too
  expect(() => pgliteDriver({ memory: true })).toThrow(/migrationsFolder/);
  expect(() => pgliteDriver({ memory: true, migrationsFolder: " " })).toThrow(
    expect.objectContaining({ code: DB_INVALID_CONFIG }),
  );
});
