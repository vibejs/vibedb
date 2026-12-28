import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { JsonLogger, Module, VibeFactory, type App } from "@usevibejs/server";
import { Pool } from "pg";
import { expect, it, onTestFinished } from "vitest";
import { defineDb } from "../src/module.ts";
import { postgresDriver } from "../src/postgres.ts";
import { createDatabase } from "./database.ts";

const lines: string[] = [];

/** Starts an app on `pool`. */
async function start(pool: Pool) {
  const driver = postgresDriver({ pool, migrationsFolder: false });
  const { DB, DbModule } = defineDb({ schema: {}, driver, pingTimeoutMs: 300 });
  @Module({ imports: [DbModule] })
  class AppModule {}
  lines.length = 0;
  const logger = new JsonLogger({ write: (line) => lines.push(line) });
  const app = await VibeFactory.create(AppModule, { logger });
  onTestFinished(() => app.close());
  return { app, db: app.get(DB) };
}

/** Ends every other connection to the database, like a Postgres that restarts. */
async function breakConnections(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  await pool.query(`select pg_terminate_backend(pid) from pg_stat_activity
    where datname = current_database() and pid <> pg_backend_pid()`);
  await pool.end();
}

const health = async (app: App) => (await app.request("/db/health")).status;

it("keeps running when an idle connection breaks", async () => {
  const url = await createDatabase();
  const pool = new Pool({ connectionString: url });
  const { app } = await start(pool);
  expect(await health(app)).toBe(200);
  // Not events.once(): it would listen for errors too, and hide a missing listener.
  const removed = new Promise((resolve) => pool.once("remove", resolve));
  await breakConnections(url);
  await removed;
  expect(await health(app)).toBe(200);
  expect(lines.join()).toContain("database connection lost");
});

it("fails only the transaction whose connection breaks", async () => {
  const url = await createDatabase();
  const { app, db } = await start(new Pool({ connectionString: url }));
  const transaction = db.transaction(async (tx) => {
    await tx.execute("select 1");
    await breakConnections(url);
    // The connection reports its end between the two queries.
    await sleep(100);
    await tx.execute("select 2");
  });
  await expect(transaction).rejects.toThrow(Error);
  expect(await health(app)).toBe(200);
});

it("closes the connection of a health query that never answers", async () => {
  const url = new URL(await createDatabase());
  const target = { host: url.hostname, port: Number(url.port) };
  const answers: Socket[] = [];
  const proxy = createServer((socket) => {
    const upstream = connect(target);
    answers.push(upstream);
    socket.on("error", () => {}).pipe(upstream);
    upstream.on("error", () => {}).pipe(socket);
    socket.on("close", () => upstream.destroy());
  });
  await once(proxy.listen(0, "127.0.0.1"), "listening");
  onTestFinished(() => void proxy.close());
  url.host = `127.0.0.1:${(proxy.address() as { port: number }).port}`;
  const { app } = await start(new Pool({ connectionString: url.href, max: 1 }));
  expect(await health(app)).toBe(200);
  for (const socket of answers) socket.unpipe().pause();
  expect(await health(app)).toBe(503);
  // The only place in the pool is free again.
  expect(await health(app)).toBe(200);
});
