# Vibe DB

**Drizzle module for vibe.js. Migrates at start, closes on shutdown.**

The package name is `@usevibejs/db`.

## Install

> **Not on npm yet.** The first version comes with vibe.js 0.2, and the commands below work from then on.

For an app with one process, or for tests, use [PGlite](https://pglite.dev), which is Postgres inside Node:

```bash
pnpm add @usevibejs/db drizzle-orm @electric-sql/pglite
pnpm add -D drizzle-kit
```

For a Postgres server, install `pg` instead of PGlite:

```bash
pnpm add @usevibejs/db drizzle-orm pg
pnpm add -D drizzle-kit @types/pg
```

## Quick start

The code below is from [examples/notes](https://github.com/vibejs/vibedb/tree/main/examples/notes), a small app with one contract and one page.

1. Describe the tables:

```ts
// server/src/db/schema.ts
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const notes = pgTable("notes", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  text: text().notNull(),
});

/** What happened to a note, and when. */
export const changes = pgTable("changes", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  noteId: integer()
    .notNull()
    .references(() => notes.id),
  action: text().notNull(),
  at: timestamp().notNull().defaultNow(),
});
```

2. Define the database. `defineDb` returns the module that opens it and the token that injects it:

```ts
// server/src/db/db.ts
import { defineDb } from "@usevibejs/db";
import { pgliteDriver } from "@usevibejs/db/pglite";
import { defineConfig } from "@usevibejs/server";
import * as v from "valibot";
import * as schema from "./schema.ts";

class DbConfig extends defineConfig({ DATA_DIR: v.optional(v.string(), "data") }) {}

export const { DB, DbModule } = defineDb({
  schema,
  driver: pgliteDriver(() => ({
    dataDir: new DbConfig().DATA_DIR,
    migrationsFolder: "drizzle",
  })),
});
```

3. Write the first migration, and one more after each change of the schema. Commit the folder `drizzle`:

```bash
pnpm drizzle-kit generate --dialect=postgresql --schema=server/src/db/schema.ts
```

`vibejs check` reports the generated JSON files as not formatted. Add `"drizzle/meta/**"` to `ignorePatterns` in `.oxfmtrc.json`.

4. Import the module in the root module:

```ts
// server/src/app.module.ts
import { Module, type AppOptions } from "@usevibejs/server";
import { DbModule } from "./db/db.ts";
import { NotesModule } from "./notes/notes.module.ts";

@Module({ imports: [DbModule, NotesModule] })
export class AppModule {}

export const appOptions: AppOptions = { basePath: "/api" };
```

5. Inject the database. It is the Drizzle instance, and it knows the tables of the schema:

```ts
// server/src/notes/notes.service.ts
import { inject } from "@usevibejs/server";
import { asc } from "drizzle-orm";
import { DB } from "../db/db.ts";
import { changes, notes } from "../db/schema.ts";

export type Note = typeof notes.$inferSelect;

export class NotesService {
  private readonly db = inject(DB);

  list(): Promise<Note[]> {
    return this.db.select().from(notes).orderBy(asc(notes.id));
  }

  /** Writes both rows or none. */
  add(text: string): Promise<Note> {
    return this.db.transaction(async (tx) => {
      const [note] = await tx.insert(notes).values({ text }).returning();
      await tx.insert(changes).values({ noteId: note.id, action: "added" });
      return note;
    });
  }
}
```

When the app starts, it applies the new migrations before anything can inject the database, and logs them as `migrations applied`. When one fails, the app does not start. On shutdown it closes the database.

## Drivers

Both drivers take their options, or a function that returns them. The function runs when the app starts and may call `inject()`.

| Option             | Driver   | Meaning                                                                                                                 |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `migrationsFolder` | both     | The folder that `drizzle-kit generate` writes, from the process directory. `false` when the database has no migrations. |
| `dataDir`          | PGlite   | The folder that keeps the data. In a container, put it on a volume.                                                     |
| `memory: true`     | PGlite   | Keeps the data in memory instead. It is gone when the process stops, so use it only in tests.                           |
| `client`           | PGlite   | Your own `PGlite` instead of a folder. It is closed on shutdown.                                                        |
| `connectionString` | Postgres | The URL of the server.                                                                                                  |
| `pool`             | Postgres | Your own `Pool` instead of a URL. It is closed on shutdown.                                                             |
| `lockTimeoutMs`    | Postgres | How long to wait while another instance migrates, 60 000 by default. Then the start fails.                              |

On a Postgres server, the database of the example looks like this:

```ts
// server/src/db/db.postgres.ts
import { defineDb } from "@usevibejs/db";
import { postgresDriver } from "@usevibejs/db/postgres";
import { defineConfig } from "@usevibejs/server";
import * as v from "valibot";
import * as schema from "./schema.ts";

class DbConfig extends defineConfig({ DATABASE_URL: v.pipe(v.string(), v.url()) }) {}

export const { DB, DbModule } = defineDb({
  schema,
  driver: postgresDriver(() => ({
    connectionString: new DbConfig().DATABASE_URL,
    migrationsFolder: "drizzle",
  })),
});
```

Instances that start at the same time apply each migration once: the driver holds an advisory lock while it migrates.

## Health

`GET /db/health` answers `{ "status": "ok" }`, or 503 `DB_UNAVAILABLE` when the database does not answer within `pingTimeoutMs`, an option of `defineDb` (2000 by default). It is below the `basePath` of the app. The contract is `dbHealth` from `@usevibejs/db/contract`.

## Tests

Give a test its own database. This one is in memory, with the migrations of the app:

```ts
// server/src/notes/notes.controller.test.ts
import { createClient } from "@usevibejs/contract";
import { JsonLogger } from "@usevibejs/server";
import { Test } from "@usevibejs/server/testing";
import { expect, it } from "vitest";
import { notesContract } from "../../../contracts/src/notes.contract.ts";
import { AppModule, appOptions } from "../app.module.ts";

it("adds a note and lists it", async () => {
  // A PGlite database in memory, with the migrations of the app.
  process.env.DATA_DIR = "memory://";
  const app = await Test.createTestingModule({
    imports: [AppModule],
    ...appOptions,
    logger: new JsonLogger({ level: "silent" }),
  }).compile();
  const api = createClient({ notes: notesContract }, { baseUrl: "/api", fetch: app.fetch });
  expect(await api.notes.add({ body: { text: " milk " } })).toMatchObject({ ok: true });
  expect(await api.notes.list()).toMatchObject({ ok: true, data: [{ id: 1, text: "milk" }] });
  await app.close();
});
```

`overrideProvider(DB)` replaces the database with a Drizzle instance of the test. Then the module opens and closes nothing.

## Error codes

[docs/errors.md](docs/errors.md) says how to fix each one.

## Local development

```bash
pnpm install
pnpm check
```

`pnpm check` formats, lints, typechecks, and runs tests at 100% per-file coverage.

## Releases

Releases use changesets. A maintainer runs the Release workflow from main. Only the first version is published by hand, because npm accepts a trusted publisher only for a package that exists.

## License

MIT. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
