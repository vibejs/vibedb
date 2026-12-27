import { deepEqual } from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Starts the built example twice on one folder: a note must survive the restart.
const cwd = join(import.meta.dirname, "../examples/notes");
const dir = mkdtempSync(join(tmpdir(), "vibedb-example-"));

/** Starts the server, sends one request, and stops the server. Returns the JSON of the answer. */
async function request(path: string, init?: RequestInit): Promise<unknown> {
  const env = { ...process.env, DATA_DIR: join(dir, "data"), PORT: "0" };
  const server = spawn(process.execPath, ["server/dist/main.js"], {
    cwd,
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(server, "exit");
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      const { msg, url } = JSON.parse(line) as { msg: string; url: string };
      if (msg === "listening") return await (await fetch(new URL(path, url), init)).json();
    }
    throw new Error("The example stopped before it listened.");
  } finally {
    server.kill();
    await exited;
  }
}

try {
  const note = { id: 1, text: "milk" };
  const added = await request("/api/notes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "milk" }),
  });
  deepEqual(added, note);
  deepEqual(await request("/api/notes"), [note]);
  deepEqual(await request("/api/db/health"), { status: "ok" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
