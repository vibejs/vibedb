import { defineContract, get, post } from "@usevibejs/contract";
import * as v from "valibot";

const note = v.object({ id: v.number(), text: v.string() });

export const notesContract = defineContract("/notes", {
  list: get("/", { response: v.array(note) }),
  add: post("/", {
    body: v.object({ text: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
    response: note,
  }),
});
