# Error codes

These codes belong to `@usevibejs/db`. The `VIBE` series belongs to the vibe.js monorepo and is not used here.

| Code                  | Meaning                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `DB_INVALID_CONFIG`   | Thrown when schema or driver is missing, a driver does not say where the data or the migrations are, or a timeout is invalid. |
| `DB_MIGRATION_FAILED` | The cause of a failed start when a migration fails. Its own cause is the driver error. The database is closed.                |
| `DB_UNAVAILABLE`      | HTTP 503 from GET /db/health when ping fails or times out.                                                                    |
