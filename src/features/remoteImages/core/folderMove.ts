// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves } from "@shared/foundation/pathMoves";

/** ノートごとの、外の画像の許可（新しい場所の行がもうあれば、そちらを残す） */
export function moveNoteImagePaths(db: DatabaseSync, moves: PathMoves): void {
  const taken = db.prepare("SELECT 1 FROM note_image_scopes WHERE project_id = ? AND path = ?");
  for (const projectId of moves.projectIds) {
    for (const row of db.prepare("SELECT id, path FROM note_image_scopes WHERE project_id = ?").all(projectId) as { id: number; path: string }[]) {
      const to = moves.rel("notes", projectId, row.path);
      if (to === row.path) continue;
      if (taken.get(projectId, to)) db.prepare("DELETE FROM note_image_scopes WHERE id = ?").run(row.id);
      else db.prepare("UPDATE note_image_scopes SET path = ? WHERE id = ?").run(to, row.id);
    }
  }
}
