// フォルダの引っ越しの知らせの取り決め（ルートは src/features/folderMove/core/routes.ts）。この Mac の画面だけ（端末には開かない）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { FolderMoveStatus } from "./types";

export const folderMoveContract = {
  "GET /api/folder-move": route<never, FolderMoveStatus>(),
  /** いま出ている知らせを閉じる（済んでいないものは、次の起動でまた出る） */
  "POST /api/folder-move/dismiss": empty<never>(),
  /** 見つからないフォルダを、ないまま済ませる（次の起動の引っ越しから効く。同じノートのフォルダを使うプロジェクトも一緒に決める） */
  "POST /api/folder-move/absent": empty<{ project_id: number }>(),
} as const satisfies Contract;
