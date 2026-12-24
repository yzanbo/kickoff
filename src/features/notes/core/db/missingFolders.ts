// 消えた守るフォルダの覚えの店（note_missing_folders の表。SQL はここだけに書く）
import type { DatabaseSync } from "node:sqlite";
import { bit } from "@/foundation/core/db/common";
import type { NoteArea } from "@shared/notes/areas";
import type { MissingMemo } from "@/features/notes/core/missingFolderModel";

export function createMissingFolderStore(db: DatabaseSync) {
  return {
    get(projectId: number, area: NoteArea, path: string): MissingMemo | null {
      const row = db.prepare("SELECT lost, dismissed FROM note_missing_folders WHERE project_id = ? AND area = ? AND path = ?").get(projectId, area, path) as { lost: string; dismissed: number } | undefined;
      return row ? { lost: JSON.parse(row.lost) as string[], dismissed: row.dismissed === 1 } : null;
    },
    /** 覚え直す（null なら忘れる） */
    set(projectId: number, area: NoteArea, path: string, memo: MissingMemo | null): void {
      if (memo === null) db.prepare("DELETE FROM note_missing_folders WHERE project_id = ? AND area = ? AND path = ?").run(projectId, area, path);
      else
        db.prepare(
          "INSERT INTO note_missing_folders (project_id, area, path, lost, dismissed) VALUES (?, ?, ?, ?, ?) ON CONFLICT (project_id, area, path) DO UPDATE SET lost = excluded.lost, dismissed = excluded.dismissed",
        ).run(projectId, area, path, JSON.stringify(memo.lost), bit(memo.dismissed));
    },
  };
}

export type MissingFolderStore = ReturnType<typeof createMissingFolderStore>;
