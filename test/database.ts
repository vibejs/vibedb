import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { onTestFinished } from "vitest";

/** Creates an empty database for one test and drops it afterwards. Returns its URL. */
export async function createDatabase(): Promise<string> {
  const server = process.env["VIBEDB_TEST_URL"];
  if (!server) throw new Error("Set VIBEDB_TEST_URL to a Postgres server. See CONTRIBUTING.md.");
  const name = `vibedb_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: server });
  await admin.query(`create database ${name}`);
  onTestFinished(async () => {
    await admin.query(`drop database ${name} with (force)`);
    await admin.end();
  });
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.href;
}

/** Writes a folder of Drizzle migrations for one test, one migration for each statement. */
export function writeMigrations(...statements: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "vibedb-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "meta"));
  const entries = statements.map((statement, idx) => {
    const tag = `000${idx}_step`;
    writeFileSync(join(dir, `${tag}.sql`), statement);
    return { idx, version: "7", when: 1_700_000_000_000 + idx, tag, breakpoints: true };
  });
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ version: "7", dialect: "postgresql", entries }),
  );
  return dir;
}
