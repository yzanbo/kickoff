// フォルダの引っ越しの知らせの取り決め（ルートは src/features/folderMove/core/routes.ts）。この Mac の画面だけ（端末には開かない）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { FolderMoveMarks, FolderMovePaths, FolderMoveStatus } from "./types";

export const folderMoveContract = {
  "GET /api/folder-move": route<never, FolderMoveStatus>(),
  /** いま出ている知らせを閉じる（済んでいないものは、次の起動でまた出る） */
  "POST /api/folder-move/dismiss": empty<never>(),
  /** 見つからないフォルダを、ないまま済ませる（次の起動の引っ越しから効く。同じノートのフォルダを使うプロジェクトも一緒に決める） */
  "POST /api/folder-move/absent": empty<{ project_id: number }>(),
  /** 引っ越したプロジェクトの済んだ印（1 つも動かしていなければ空） */
  "GET /api/folder-move/marks": route<never, FolderMoveMarks>(),
  /** 画面の保存を付け替えるための、前のパスといまのパス */
  "GET /api/folder-move/paths": route<never, FolderMovePaths>(),
} as const satisfies Contract;
