import { flushPromises, mount } from "@usevibejs/ui/testing";
import { expect, it } from "vitest";
import { API, createApi } from "./api.ts";
import App from "./App.vibe";

it("adds a note and shows it in the list", async () => {
  const notes = [{ id: 1, text: "first" }];
  const api = createApi(async (request) => {
    if (request.method === "GET") return Response.json(notes);
    const note = { id: 2, text: (await request.json()).text };
    notes.push(note);
    return Response.json(note);
  });
  const page = mount(App, { provide: { [API]: api } });
  await flushPromises();
  await page.get("input").setValue("second");
  await page.get("form").trigger("submit");
  await flushPromises();
  expect(page.findAll("li").map((item) => item.text())).toEqual(["first", "second"]);
});
