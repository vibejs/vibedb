# Error codes

These codes belong to `@usevibejs/db`. The `VIBE` codes belong to vibe.js. An error that stops the start of the app is the `cause` of the error that vibe.js prints.

## `DB_INVALID_CONFIG`

An option is missing or wrong. The app does not start. The message names the option.

- `schema` is the object with the tables: `import * as schema from "./schema.ts"`.
- `driver` is `pgliteDriver(…)` or `postgresDriver(…)`.
- `migrationsFolder` is the folder that `drizzle-kit generate` writes, or `false` for a database without migrations.
- `pgliteDriver` needs exactly one of `dataDir`, `client` and `memory: true`.
- `postgresDriver` needs a `connectionString` or a `pool`. A missing environment variable leaves the string empty.
- `pingTimeoutMs` and `lockTimeoutMs` are whole numbers of milliseconds, at least 1.

## `DB_MIGRATION_FAILED`

A migration failed. The app does not start. The `cause` is the error of the database or of the file system. The new migrations run in one transaction, so none of them was applied.

- `ENOENT` with `_journal.json`: the folder is not there. A relative `migrationsFolder` starts at the directory of the process. Commit the folder and copy it into the container image.
- An error of a statement: correct the SQL file of that migration, then start the app again. A new `NOT NULL` column without a default fails on a table with rows.
- `Could not take the migration lock`: another instance still migrates, or its connection hangs. `select pid from pg_locks where locktype = 'advisory' and objid = 1986617957 and granted` names the connection, and `select pg_terminate_backend(<pid>)` ends it. When your migrations take longer than a minute, raise `lockTimeoutMs`.

## `DB_UNAVAILABLE`

The database did not answer the health check. `GET /db/health` answers 503 when the database returns an error, or nothing within `pingTimeoutMs`.

- Check that the server runs and that the app can reach it: `psql "$DATABASE_URL" -c "select 1"`.
- When it answers there, all connections of the pool are in use. Look for queries that hang and for transactions that wait for something else than the database.
