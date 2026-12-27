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
