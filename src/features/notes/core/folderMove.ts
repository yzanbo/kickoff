// フォルダの引っ越し（features/folderMove）が呼ぶ、消えたフォルダの覚え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { NoteArea } from "@shared/notes/areas";
import { createMissingFolderStore } from "./db/missingFolders";

/** 守るフォルダが消えた知らせを、閉じたことにしておく（フォルダがないまま使い始めると、利用者が決めたとき） */
export const dismissMissingFolder = (db: DatabaseSync, projectId: number, area: NoteArea, path: string): void => createMissingFolderStore(db).set(projectId, area, path, { lost: [], dismissed: true });
