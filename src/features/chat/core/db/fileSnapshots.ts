import type { DatabaseSync } from "node:sqlite";
import type { SkippedFile } from "@shared/chat/fileRestore";
import { fileSnapshotsTable } from "@/features/chat/core/schema";

/** ファイルの控えの 1 行（表 file_snapshots） */
export interface FileSnapshotRow {
  id: number;
  chat_id: number;
  kind: "start" | "end";
  /** 作業を始めた自分の発言の message_uuid（start だけ） */
  prompt_id: string | null;
  /** 頼んだときのチャットの最後の記録の ID */
  position: number;
  workdir: string;
  /** 控えの Git の木（取れなかった・取っている途中は null） */
  tree: string | null;
  skipped: SkippedFile[];
  created_at: string;
}

/** ファイルの控えの店。知らせは出さない（画面は巻き戻すときに API で聞く） */
export function createFileSnapshotStore(db: DatabaseSync) {
  const rows = fileSnapshotsTable.on(db);
  return {
    /** 頼んだ時点で行を置く（行の ID の順が頼んだ順。木はあとで done で書く） */
    begin: (row: Pick<FileSnapshotRow, "chat_id" | "kind" | "prompt_id" | "position" | "workdir">): FileSnapshotRow => rows.insert(row),
    done(id: number, taken: Pick<FileSnapshotRow, "tree" | "skipped">): void {
      if (rows.get(id)) rows.update(id, taken);
    },
    /** チャットの控え（頼んだ順） */
    list: (chatId: number): FileSnapshotRow[] => rows.list("chat_id = ?", [chatId]),
    /** 残っている控えの ID（ids のうち。チャットを消すと表の行も消えるので、置き場の参照の片付けに使う） */
    existing(ids: readonly number[]): Set<number> {
      if (ids.length === 0) return new Set();
      return new Set(rows.list(`id IN (${ids.map(() => "?").join(", ")})`, [...ids]).map((r) => r.id));
    },
  };
}

export type FileSnapshotStore = ReturnType<typeof createFileSnapshotStore>;
