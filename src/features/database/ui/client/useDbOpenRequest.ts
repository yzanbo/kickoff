// ⌘K（と AI の開くツール）から「DB」の画面に頼む 1 件（接続を選ぶ・テーブルのタブを開く）。頼みの種類はここで足す
import { useEffect } from "react";
import type { ToolViewOpenRequest } from "@/features/projects/ui";
import type { DbTableTarget } from "@/features/database/ui/dbPaletteModel";
import { requestDbClient } from "@/features/database/ui/state/dbClientRequests";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「DB」の画面でその接続を選ぶ（木で開いて一覧を出す。worktree は探した作業場所のワークツリーで、本体なら省く） */
    dbConnection: { connectionId: number; worktree?: string };
    /** 「DB」の画面でそのテーブル・ビューのタブを開く */
    dbTable: { table: DbTableTarget; worktree?: string };
  }
}

/**
 * 画面に渡された頼みを、その置き場所の DB クライアントに渡す（DB クライアントは開いたときに読むので、まだ描いていなければ描いたときに受け取る）。
 * 頼みはツールパネルがすぐ片付けるので、頼みが来たときに 1 回だけ渡す
 */
export function useDbOpenRequest(surfaceKey: string, request: ToolViewOpenRequest | undefined): void {
  useEffect(() => {
    if (request?.kind === "dbConnection") requestDbClient(surfaceKey, { kind: "focus", connectionId: request.connectionId });
    else if (request?.kind === "dbTable") requestDbClient(surfaceKey, { kind: "table", ...request.table });
  }, [surfaceKey, request]);
}
