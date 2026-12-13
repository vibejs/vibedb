import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolConfig } from "pg";
import { DB_INVALID_CONFIG, DbError } from "./errors.ts";
import type { DbDriver } from "./module.ts";

export interface PostgresDriverOptions {
  readonly connectionString?: string;
  /** A caller-owned pool. The module still closes it on shutdown. */
  readonly pool?: Pool;
  readonly migrationsFolder?: string;
}

/** Advisory lock key that serializes migrations across app instances sharing one database. */
const MIGRATION_LOCK = 0x76_69_62_65;

/** A node-postgres driver. Install `pg` when you import `@usevibejs/db/postgres`. */
export function postgresDriver(options: PostgresDriverOptions): DbDriver {
  const connectionString = options.connectionString?.trim();
  if (options.pool === undefined && (connectionString === undefined || connectionString === "")) {
    throw new DbError(DB_INVALID_CONFIG, "postgresDriver requires a connection string or a pool.");
  }
  return {
    async open(schema) {
      const pool = options.pool ?? new Pool({ connectionString });
      const db = drizzle({ client: pool, schema });
      return {
        db,
        async migrate() {
          if (options.migrationsFolder === undefined) return;
          // Drizzle's migrator takes no lock, so two instances booting together would both apply
          // the same migration. The lock lives on one connection; destroying that connection
          // afterwards releases it even when the migration fails.
          const client = await pool.connect();
          try {
            await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
            await migrate(drizzle({ client, schema }), {
              migrationsFolder: options.migrationsFolder,
            });
          } finally {
            client.release(true);
          }
        },
        async close() {
          await pool.end();
        },
        async ping() {
          await db.execute(sql`select 1`);
        },
      };
    },
  };
}

export type { PoolConfig };
