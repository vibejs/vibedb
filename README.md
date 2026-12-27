# Vibe DB

**Drizzle module for vibe.js. Migrate on bootstrap, close on shutdown.**

The package name is `@usevibejs/db`.

## Install

```bash
pnpm add @usevibejs/db @usevibejs/server @usevibejs/contract drizzle-orm
```

`drizzle-orm` is a peer dependency, so your schema and this module share one copy.

## Quick start

`DbModule.forRoot({ schema, driver })` opens the driver, applies the migrations before anything can inject the database, and closes it during shutdown. `inject(DB)` is the open database. `GET /db/health` is the health contract; it answers 503 when the ping fails or takes longer than `pingTimeoutMs` (default 2000). With `@usevibejs/db/postgres`, migrations hold a Postgres advisory lock, so app instances that start together apply each migration once. An instance that waits longer than `lockTimeoutMs` (default 60 000) for that lock fails to start.

Every driver needs `migrationsFolder`, the folder that `drizzle-kit generate` writes. `false` says that the database has no migrations. The applied migrations are logged as `migrations applied`.

```ts
import { DbModule } from "@usevibejs/db";
import { pgliteDriver } from "@usevibejs/db/pglite";

DbModule.forRoot({
  schema,
  driver: pgliteDriver({ dataDir: "./data", migrationsFolder: "./drizzle" }),
});
```

Install `pg` before importing `@usevibejs/db/postgres`. Tests and single-process apps can use `@usevibejs/db/pglite`. `dataDir` is the folder that keeps the data; in a container, put it on a volume. A test passes `memory: true` instead, and its data is gone when the process stops.

## Error codes

See [docs/errors.md](docs/errors.md).

## Local development

```bash
pnpm install
pnpm check
```

`pnpm check` formats, lints, typechecks, and runs tests at 100% per-file coverage.

## Releases

Releases use changesets. A maintainer runs the Release workflow from main. Do not publish by hand.

## License

MIT. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
