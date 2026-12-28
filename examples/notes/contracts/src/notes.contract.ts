import { defineContract, get, post } from "@usevibejs/contract";
import * as v from "valibot";

const note = v.object({ id: v.number(), text: v.string() });

export const notesContract = defineContract("/notes", {
  list: get("/", { access: "public", response: v.array(note) }),
  add: post("/", {
    access: "public",
    invalidates: ["list"],
    body: v.object({ text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(2000)) }),
    response: note,
  }),
});
