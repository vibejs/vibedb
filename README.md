# Vibe DB

**Drizzle module for vibe.js. Migrates at start, closes on shutdown.**

The package name is `@usevibejs/db`.

## Install

```bash
pnpm add @usevibejs/db @usevibejs/server @usevibejs/contract drizzle-orm
```

`drizzle-orm` is a peer dependency, so your schema and this module share one copy.

## Quick start

`defineDb({ schema, driver })` returns the module that opens the database and the token that injects it:

```ts
import { defineDb } from "@usevibejs/db";
import { pgliteDriver } from "@usevibejs/db/pglite";
import * as schema from "./schema.ts";

export const { DB, DbModule } = defineDb({
  schema,
  driver: pgliteDriver({ dataDir: "./data", migrationsFolder: "./drizzle" }),
});
```

Import `DbModule` in the root module. Every provider can then inject the Drizzle instance, which knows the tables of `schema`:

```ts
import { inject } from "@usevibejs/server";
import { DB } from "./db.ts";
import { notes } from "./schema.ts";

export class NotesService {
  private readonly db = inject(DB);

  list() {
    return this.db.select().from(notes);
  }
}
```

The module applies the migrations before anything can inject the database, and closes it during shutdown. `GET /db/health` is the health contract; it answers 503 when the ping fails or takes longer than `pingTimeoutMs` (default 2000). With `@usevibejs/db/postgres`, migrations hold a Postgres advisory lock, so app instances that start together apply each migration once. An instance that waits longer than `lockTimeoutMs` (default 60 000) for that lock fails to start.

Every driver needs `migrationsFolder`, the folder that `drizzle-kit generate` writes. `false` says that the database has no migrations. The applied migrations are logged as `migrations applied`.

Install `pg` before importing `@usevibejs/db/postgres`. Tests and single-process apps can use `@usevibejs/db/pglite`. `dataDir` is the folder that keeps the data; in a container, put it on a volume. A test passes `memory: true` instead, and its data is gone when the process stops.

A driver also takes a function of options. It runs when the app starts, and it may call `inject()`, so settings can come from a config class:

```ts
postgresDriver(() => ({
  connectionString: inject(AppConfig).DATABASE_URL,
  migrationsFolder: "./drizzle",
}));
```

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
