import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { expect, it } from "vitest";
import { DB_INVALID_CONFIG } from "./errors.ts";
import { pgliteDriver, type PgliteDriverOptions } from "./pglite.ts";

it("opens an owned client and skips migration when no folder is configured", async () => {
  const opened = await pgliteDriver({ memory: true }).open({});
  await opened.migrate();
  await opened.ping();
  await opened.close();
  await expect(opened.ping()).rejects.toThrow(Error);
});

it("keeps the data of a dataDir after a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vibedb-"));
  try {
    const driver = pgliteDriver({ dataDir: join(dir, "data") });
    const first = await driver.open({});
    await (first.db as PgliteDatabase).execute(sql`create table notes as select 'kept' as text`);
    await first.close();
    const second = await driver.open({});
    const { rows } = await (second.db as PgliteDatabase).execute(sql`select text from notes`);
    await second.close();
    expect(rows).toEqual([{ text: "kept" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("rejects options that do not say where the data is kept", () => {
  for (const options of [
    {},
    { dataDir: " " },
    { memory: false },
    { dataDir: "data", memory: true },
  ]) {
    expect(() => pgliteDriver(options as PgliteDriverOptions)).toThrow(
      expect.objectContaining({ code: DB_INVALID_CONFIG }),
    );
  }
  // @ts-expect-error -- TypeScript asks for the storage too
  expect(() => pgliteDriver({ migrationsFolder: "drizzle" })).toThrow(/dataDir/);
});
