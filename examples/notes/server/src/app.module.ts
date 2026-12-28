import { Module, type AppOptions } from "@usevibejs/server";
import { DbModule } from "./db/db.ts";
import { NotesModule } from "./notes/notes.module.ts";

@Module({ imports: [DbModule, NotesModule] })
export class AppModule {}

export const appOptions: AppOptions = { basePath: "/api" };
