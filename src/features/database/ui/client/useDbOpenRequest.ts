// ⌘K・AI の開くツール・ツールの行から「DB」の画面に頼む 1 件（接続を選ぶ・テーブルのタブを開く・SQL のタブを開く）。頼みの種類はここで足す
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import type { ToolViewOpenRequest } from "@/features/projects/ui";
import type { DbTableTarget } from "@/features/database/ui/dbPaletteModel";
import { requestDbClient } from "@/features/database/ui/state/dbClientRequests";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「DB」の画面でその接続を選ぶ（木で開いて一覧を出す） */
    dbConnection: { connectionId: number };
    /** 「DB」の画面でそのテーブル・ビューのタブを開く */
    dbTable: { table: DbTableTarget };
    /** 「DB」の画面でその接続の新しい SQL のタブに SQL を入れて開く */
    dbSql: { connectionId: number; sql: string };
  }
}

/**
 * 画面に渡された頼みを、その置き場所の DB クライアントに 1 回だけ渡す（usePendingRequest。頼みはツールパネルがすぐ片付ける）。
 * DB クライアントは開いたときに読むので、まだ描いていなければ requestDbClient が預け、描いたときに受け取る（ここでは待たない）
 */
export function useDbOpenRequest(surfaceKey: string, request: ToolViewOpenRequest | undefined): void {
  usePendingRequest(request, {
    apply: (wanted) => {
      if (wanted.kind === "dbConnection") requestDbClient(surfaceKey, { kind: "focus", connectionId: wanted.connectionId });
      else if (wanted.kind === "dbTable") requestDbClient(surfaceKey, { kind: "table", ...wanted.table });
      else if (wanted.kind === "dbSql") requestDbClient(surfaceKey, { kind: "sqlDraft", connectionId: wanted.connectionId, sql: wanted.sql });
      return true;
    },
  });
}
