// oxlint-disable typescript/no-extraneous-class -- module classes are containers
import {
  Controller,
  Handle,
  HttpError,
  Logger,
  Module,
  inject,
  token,
  type DynamicModule,
  type OnApplicationShutdown,
  type Token,
} from "@usevibejs/server";
import { dbHealth } from "./contract.ts";
import { DB_INVALID_CONFIG, DB_MIGRATION_FAILED, DB_UNAVAILABLE, DbError } from "./errors.ts";

/** A database opened by a driver. `db` is the Drizzle instance for that driver. */
export interface OpenedDatabase<TDb = unknown> {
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
export interface DbDriver<
  TSchema extends Record<string, unknown> = Record<string, unknown>,
  TDb = unknown,
> {
  open(schema: TSchema, logger: Logger): Promise<OpenedDatabase<TDb>>;
}

export interface DbModuleOptions<
  TSchema extends Record<string, unknown> = Record<string, unknown>,
  TDb = unknown,
> {
  readonly schema: TSchema;
  readonly driver: DbDriver<TSchema, TDb>;
  /** Milliseconds `GET /db/health` waits for the ping before it answers 503. Default 2000. */
  readonly pingTimeoutMs?: number;
}

/** Inject this to use the opened database. */
export const DB: Token<OpenedDatabase> = token<OpenedDatabase>("DB");

const PING_TIMEOUT: Token<number> = token<number>("DB_PING_TIMEOUT");

/** Rejects when `ping` has not settled after `ms`, so a hung pool still answers 503. */
async function within(ping: Promise<void>, ms: number): Promise<void> {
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

class DbLifecycle implements OnApplicationShutdown {
  private readonly opened = inject(DB);

  async onApplicationShutdown(): Promise<void> {
    await this.opened.close();
  }
}

/** Opens and migrates the database, so everything that injects it finds the current tables. */
async function openMigrated(options: DbModuleOptions, logger: Logger): Promise<OpenedDatabase> {
  const opened = await options.driver.open(options.schema, logger);
  try {
    await opened.migrate();
  } catch (error) {
    // The migration error is the one to report, also when closing fails too.
    await opened.close().catch(() => {});
    throw new DbError(DB_MIGRATION_FAILED, "Database migration failed.", { cause: error });
  }
  return opened;
}

@Controller(dbHealth)
class DbHealthController {
  private readonly opened = inject(DB);
  private readonly timeoutMs = inject(PING_TIMEOUT);

  @Handle(dbHealth.check)
  async check(): Promise<{ status: "ok" }> {
    try {
      await within(this.opened.ping(this.timeoutMs), this.timeoutMs);
    } catch (error) {
      throw new HttpError(503, DB_UNAVAILABLE, "Database is unavailable.", { cause: error });
    }
    return { status: "ok" };
  }
}

function assertOptions(options: DbModuleOptions): void {
  const { schema, driver, pingTimeoutMs } = options;
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) {
    throw new DbError(DB_INVALID_CONFIG, "schema must be an object.");
  }
  if (driver === undefined || driver === null || typeof driver.open !== "function") {
    throw new DbError(DB_INVALID_CONFIG, "driver.open must be a function.");
  }
  if (pingTimeoutMs !== undefined && (!Number.isInteger(pingTimeoutMs) || pingTimeoutMs < 1)) {
    throw new DbError(DB_INVALID_CONFIG, "pingTimeoutMs must be a positive integer.");
  }
}

/** Opens `driver` for `schema`, migrates it while the application starts, and closes it on shutdown. */
@Module({})
export class DbModule {
  static forRoot<TSchema extends Record<string, unknown>, TDb>(
    options: DbModuleOptions<TSchema, TDb>,
  ): DynamicModule {
    assertOptions(options);
    return {
      module: DbModule,
      global: true,
      controllers: [DbHealthController],
      providers: [
        DbLifecycle,
        { provide: PING_TIMEOUT, useValue: options.pingTimeoutMs ?? 2000 },
        // Not `inject: [Logger]`: a factory with a class in that list is built after the others, and
        // a class that another factory needs could not inject DB.
        { provide: DB, useFactory: () => openMigrated(options, inject(Logger)) },
      ],
      exports: [DB],
    };
  }
}
