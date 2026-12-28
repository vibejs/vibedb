import { defineConfig } from "vitest/config";

/** The tests against a real Postgres. They need `VIBEDB_TEST_URL`; see CONTRIBUTING.md. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    testTimeout: 30000,
    coverage: {
      provider: "v8",
      include: ["src/postgres.ts"],
      thresholds: { 100: true, perFile: true },
    },
  },
});
