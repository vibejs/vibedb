import {
  Controller,
  Handle,
  HttpError,
  inject,
  Logger,
  Module,
  token,
  type Class,
  type OnApplicationShutdown,
  type Token,
} from "@usevibejs/server";
import { dbHealth } from "./contract.ts";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED, DB_UNAVAILABLE, DbError } from "./errors.ts";

/** A database opened by a driver. `db` is the Drizzle instance for that driver. */
export interface OpenedDatabase<TDb extends object = object> {
  readonly db: TDb;
  migrate(): Promise<void>;
  close(): Promise<void>;
  /** Rejects when the database does not answer. After `timeoutMs` nobody waits for the answer. */
  ping(timeoutMs: number): Promise<void>;
}

/**
 * Opens a database for a Drizzle schema. The module migrates it before anything can inject it, and
 * closes it on shutdown. `logger` is the logger of the application.
 */
export type DbDriver<
  TSchema extends Record<string, unknown> = Record<string, unknown>,
  TDb extends object = object,
> = (schema: TSchema, logger: Logger) => Promise<OpenedDatabase<TDb>>;

export interface DbOptions<TSchema extends Record<string, unknown>, TDb extends object> {
  readonly schema: TSchema;
  readonly driver: DbDriver<TSchema, TDb>;
  /** Milliseconds `GET /db/health` waits for the ping before it answers 503. Default 2000. */
  readonly pingTimeoutMs?: number;
}

/** What `defineDb()` returns. */
export interface DefinedDb<TDb extends object> {
  /** Injects the Drizzle instance: `inject(DB)`. */
  readonly DB: Token<TDb>;
  /** Opens and migrates the database at start and closes it on shutdown. Import it once. */
  readonly DbModule: Class;
}

/** Rejects when `ping` has not settled after `ms`, so a hung pool still answers 503. */
async function within(ping: Promise<void> | undefined, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Ping took longer than ${ms} ms.`)), ms);
  });
  try {
    await Promise.race([ping, late]);
  } finally {
    clearTimeout(timer);
  }
}

function assertOptions(options: {
  readonly schema: unknown;
  readonly driver: unknown;
  readonly pingTimeoutMs?: number;
}): void {
  const { schema, driver, pingTimeoutMs } = options;
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) {
    throw new DbError(DB_INVALID_CONFIG, "schema must be an object.");
  }
  if (typeof driver !== "function") {
    throw new DbError(DB_INVALID_CONFIG, "driver must be a driver, such as postgresDriver(…).");
  }
  if (pingTimeoutMs !== undefined && (!Number.isInteger(pingTimeoutMs) || pingTimeoutMs < 1)) {
    throw new DbError(DB_INVALID_CONFIG, "pingTimeoutMs must be a positive integer.");
  }
}

/** Defines the database of an app: the module that opens it, and the token that injects it. */
export function defineDb<TSchema extends Record<string, unknown>, TDb extends object>(
  options: DbOptions<TSchema, TDb>,
): DefinedDb<TDb> {
  assertOptions(options);
  const { schema, driver, pingTimeoutMs = 2000 } = options;
  const DB = token<TDb>("DB");
  // By the injected instance, so a test that replaces DB opens, pings and closes nothing.
  const databases = new WeakMap<TDb, OpenedDatabase<TDb>>();

  /** Opens and migrates the database, so everything that injects it finds the current tables. */
  async function open(logger: Logger): Promise<TDb> {
    const opened = await driver(schema, logger);
    try {
      await opened.migrate();
    } catch (error) {
      // The migration error is the one to report, also when closing fails too.
      await opened.close().catch(() => {});
      throw new DbError(DB_MIGRATION_FAILED, "Database migration failed.", { cause: error });
    }
    databases.set(opened.db, opened);
    return opened.db;
  }

  @Controller(dbHealth)
  class DbHealthController {
    private readonly opened = databases.get(inject(DB));

    @Handle(dbHealth.check)
    async check(): Promise<{ status: "ok" }> {
      try {
        await within(this.opened?.ping(pingTimeoutMs), pingTimeoutMs);
      } catch (error) {
        throw new HttpError(503, DB_UNAVAILABLE, "Database is unavailable.", { cause: error });
      }
      return { status: "ok" };
    }
  }

  @Module({
    global: true,
    controllers: [DbHealthController],
    // Not `inject: [Logger]`: a factory with a class in that list is built after the others, and a
    // class that another factory needs could not inject DB.
    providers: [{ provide: DB, useFactory: () => open(inject(Logger)) }],
    exports: [DB],
  })
  class DbModule implements OnApplicationShutdown {
    private readonly opened = databases.get(inject(DB));

    async onApplicationShutdown(): Promise<void> {
      await this.opened?.close();
    }
  }

  return { DB, DbModule };
}
