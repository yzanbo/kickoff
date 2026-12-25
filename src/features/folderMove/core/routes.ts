// フォルダの引っ越しの知らせのルート（取り決め @shared/folderMove/contract.ts）
import { z } from "zod";
import { folderMoveContract } from "@shared/folderMove/contract";
import type { FolderMoveStatus } from "@shared/folderMove/types";
import { implement } from "@/foundation/core/http/implement";

export interface MoveNotice {
  status(): FolderMoveStatus;
  dismiss(): void;
  /** 見つからないフォルダを、ないまま済ませる */
  settleAbsent(projectId: number): void;
}

export function folderMoveRoutes(notice: MoveNotice) {
  return implement(folderMoveContract, {
    context: {},
    "GET /api/folder-move": { run: () => notice.status() },
    "POST /api/folder-move/dismiss": { run: () => notice.dismiss() },
    "POST /api/folder-move/absent": { body: z.object({ project_id: z.number().int().positive() }), run: ({ body }) => notice.settleAbsent(body.project_id) },
  });
}
