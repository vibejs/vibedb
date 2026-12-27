import type { Logger } from "@usevibejs/server";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";
import { DB_INVALID_CONFIG, DbError } from "./errors.ts";
import { assertMigrationsFolder, migrateAndLog } from "./migrations.ts";
import type { OpenedDatabase } from "./module.ts";

export interface PostgresDriverOptions {
  readonly connectionString?: string;
  /** A caller-owned pool. The module still closes it on shutdown. */
  readonly pool?: Pool;
  /** The folder of the Drizzle migrations. `false` says that the database has none. */
  readonly migrationsFolder: string | false;
  /** Milliseconds to wait while another connection holds the migration lock. Default 60 000. */
  readonly lockTimeoutMs?: number;
}

/** Advisory lock key that serializes migrations across app instances sharing one database. */
const MIGRATION_LOCK = 0x76_69_62_65;

/** Takes the migration lock on `client`, which keeps it until its connection ends. */
async function lockMigrations(client: PoolClient, timeoutMs: number): Promise<void> {
  await client.query("select set_config('lock_timeout', $1, false)", [`${timeoutMs}ms`]);
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
  } catch (error) {
    throw new Error(
      `Could not take the migration lock, pg_advisory_lock(${MIGRATION_LOCK}), within ${timeoutMs} ms.`,
      { cause: error },
    );
  }
  // The limit is for this lock only, not for the locks that a migration takes.
  await client.query("reset lock_timeout");
}

/**
 * A node-postgres driver. Install `pg` when you import `@usevibejs/db/postgres`. A function of
 * options runs when the app starts and may call `inject()`.
 */
export function postgresDriver(options: PostgresDriverOptions | (() => PostgresDriverOptions)) {
  return async <TSchema extends Record<string, unknown>>(
    schema: TSchema,
    logger: Logger,
  ): Promise<OpenedDatabase<NodePgDatabase<TSchema>>> => {
    const {
      connectionString,
      pool: given,
      migrationsFolder,
      lockTimeoutMs = 60_000,
    } = typeof options === "function" ? options() : options;
    if (given === undefined && !connectionString?.trim()) {
      throw new DbError(
        DB_INVALID_CONFIG,
        "postgresDriver requires a connection string or a pool.",
      );
    }
    assertMigrationsFolder(migrationsFolder);
    if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < 1) {
      throw new DbError(DB_INVALID_CONFIG, "lockTimeoutMs must be a positive integer.");
    }
    const pool = given ?? new Pool({ connectionString: connectionString?.trim() });
    // Without a listener, a connection that breaks while nobody uses it stops the process.
    pool.on("error", (error) => logger.warn("database connection lost", { error }));
    // The same goes for one that breaks between two queries of a transaction. The next one fails.
    pool.on("connect", (client) => client.on("error", () => {}));
    const db = drizzle({ client: pool, schema });
    return {
      db,
      async migrate() {
        if (migrationsFolder === false) return;
        // Drizzle's migrator takes no lock, so two instances booting together would both apply
        // the same migration. The lock lives on one connection; destroying that connection
        // afterwards releases it even when the migration fails.
        const client = await pool.connect();
        try {
          await lockMigrations(client, lockTimeoutMs);
          const locked = drizzle({ client, schema });
          await migrateAndLog(locked, migrationsFolder, logger, () =>
            migrate(locked, { migrationsFolder }),
          );
        } finally {
          client.release(true);
        }
      },
      async close() {
        await pool.end();
      },
      async ping(timeoutMs) {
        // The timeout also closes the connection, so hanging pings do not fill the pool.
        const query = { text: "select 1", query_timeout: timeoutMs };
        await pool.query(query);
      },
    };
  };
}
