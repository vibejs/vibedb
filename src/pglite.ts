import { PGlite } from "@electric-sql/pglite";
import type { Logger } from "@usevibejs/server";
import { sql } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { DB_INVALID_CONFIG, DbError } from "./errors.ts";
import { assertMigrationsFolder, migrateAndLog } from "./migrations.ts";
import type { OpenedDatabase } from "./module.ts";

interface PgliteOptions {
  /** The folder that keeps the data. */
  readonly dataDir?: string;
  /** Keeps the data in memory, for tests: it is gone when the process stops. */
  readonly memory?: true;
  /** A caller-owned client. The module still closes it on shutdown. */
  readonly client?: PGlite;
  /** The folder of the Drizzle migrations. `false` says that the database has none. */
  readonly migrationsFolder: string | false;
}

/** Needs one of `dataDir`, `memory` and `client`. */
export type PgliteDriverOptions = PgliteOptions &
  ({ readonly client: PGlite } | { readonly memory: true } | { readonly dataDir: string });

/**
 * A PGlite driver for tests and single-process apps. A function of options runs when the app starts
 * and may call `inject()`.
 */
export function pgliteDriver(options: PgliteDriverOptions | (() => PgliteDriverOptions)) {
  return async <TSchema extends Record<string, unknown>>(
    schema: TSchema,
    logger: Logger,
  ): Promise<OpenedDatabase<PgliteDatabase<TSchema>>> => {
    const {
      dataDir,
      memory,
      client: given,
      migrationsFolder,
    } = typeof options === "function" ? options() : options;
    if ([dataDir?.trim(), memory, given].filter(Boolean).length !== 1) {
      throw new DbError(
        DB_INVALID_CONFIG,
        "pgliteDriver needs exactly one of dataDir, client and memory: true, which loses the data when the process stops.",
      );
    }
    assertMigrationsFolder(migrationsFolder);
    const client = given ?? new PGlite(dataDir);
    const db = drizzle({ client, schema });
    return {
      db,
      async migrate() {
        if (migrationsFolder === false) return;
        await migrateAndLog(db, migrationsFolder, logger, () => migrate(db, { migrationsFolder }));
      },
      async close() {
        await client.close();
      },
      async ping() {
        await db.execute(sql`select 1`);
      },
    };
  };
}
