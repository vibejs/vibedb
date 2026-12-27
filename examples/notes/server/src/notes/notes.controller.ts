import { Controller, Handle, inject, type Ctx } from "@usevibejs/server";
import { notesContract } from "../../../contracts/src/notes.contract.ts";
import { NotesService, type Note } from "./notes.service.ts";

@Controller(notesContract)
export class NotesController {
  private readonly notes = inject(NotesService);

  @Handle(notesContract.list)
  list(): Promise<Note[]> {
    return this.notes.list();
  }

  @Handle(notesContract.add)
  add(ctx: Ctx<typeof notesContract.add>): Promise<Note> {
    return this.notes.add(ctx.body.text);
  }
}
