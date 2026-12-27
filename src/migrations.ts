import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Logger } from "@usevibejs/server";
import { sql, type SQL } from "drizzle-orm";
import { DB_INVALID_CONFIG, DbError } from "./errors.ts";

/** The part of a Drizzle database that both drivers have. */
interface Queries {
  execute(query: SQL): PromiseLike<{ rows: unknown[] }>;
}

/** Throws unless the app names its migrations folder, or says `false` for no migrations. */
export function assertMigrationsFolder(folder: unknown): void {
  if (folder === false || (typeof folder === "string" && folder.trim() !== "")) return;
  throw new DbError(
    DB_INVALID_CONFIG,
    "migrationsFolder must be the folder of the Drizzle migrations, or false for a database without migrations.",
  );
}

/** The time of the newest applied migration. Drizzle applies the entries of the journal after it. */
async function newest(db: Queries): Promise<number> {
  const table = await db.execute(sql`select to_regclass('drizzle.__drizzle_migrations') as name`);
  if ((table.rows[0] as { name: unknown }).name === null) return 0;
  const last = await db.execute(
    sql`select max(created_at) as time from drizzle.__drizzle_migrations`,
  );
  return Number((last.rows[0] as { time: unknown }).time);
}

/** Runs `migrate`, the Drizzle migrator, and logs the migrations of `folder` that it applied. */
export async function migrateAndLog(
  db: Queries,
  folder: string,
  logger: Logger,
  migrate: () => Promise<unknown>,
): Promise<void> {
  const journal = JSON.parse(readFileSync(resolve(folder, "meta/_journal.json"), "utf8")) as {
    entries: { when: number; tag: string }[];
  };
  const before = await newest(db);
  await migrate();
  const applied = journal.entries.filter(({ when }) => when > before).map(({ tag }) => tag);
  if (applied.length > 0) logger.info("migrations applied", { migrations: applied });
}
