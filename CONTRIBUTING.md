# Contributing

Use Node ^24.15.0 or >=26 and pnpm 12.14.0. `pnpm check` covers formatting, lint, strict TypeScript, and 100% per-file coverage. Add a changeset for every user-visible change after 0.1.0. Never add attribution trailers.

`pnpm examples:check` checks and builds [examples/notes](examples/notes) against the built package and starts it. The TypeScript blocks of the README are files of that example: change both together.

`pnpm test:postgres` runs the tests of `src/postgres.ts` against a real Postgres, also in CI. Each test creates its own database and drops it:

```bash
docker run --rm -d --name vibedb-postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17-alpine
VIBEDB_TEST_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test:postgres
```
