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
