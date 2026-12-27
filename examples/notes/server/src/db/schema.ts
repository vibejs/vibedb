import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const notes = pgTable("notes", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  text: text().notNull(),
});

/** What happened to a note, and when. */
export const changes = pgTable("changes", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  noteId: integer()
    .notNull()
    .references(() => notes.id),
  action: text().notNull(),
  at: timestamp().notNull().defaultNow(),
});
