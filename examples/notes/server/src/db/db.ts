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
