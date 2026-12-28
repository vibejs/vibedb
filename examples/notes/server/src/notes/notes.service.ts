import { inject } from "@usevibejs/server";
import { asc } from "drizzle-orm";
import { DB } from "../db/db.ts";
import { changes, notes } from "../db/schema.ts";

export type Note = typeof notes.$inferSelect;

export class NotesService {
  private readonly db = inject(DB);

  list(): Promise<Note[]> {
    return this.db.select().from(notes).orderBy(asc(notes.id));
  }

  /** Writes both rows or none. */
  add(text: string): Promise<Note> {
    return this.db.transaction(async (tx) => {
      const [note] = await tx.insert(notes).values({ text }).returning();
      await tx.insert(changes).values({ noteId: note.id, action: "added" });
      return note;
    });
  }
}
