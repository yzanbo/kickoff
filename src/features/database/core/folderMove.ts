// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves } from "@shared/foundation/pathMoves";

/** 接続の手順ノートと、SQLite のファイル。準備のコマンド prep は変えない（確かめた中身の写し prep_confirmed と合わなくなり、確かめ直しになるため） */
export function moveDatabasePaths(db: DatabaseSync, moves: PathMoves): void {
  const rows = db.prepare("SELECT id, project_id, note_path, file_path FROM db_connections").all() as { id: number; project_id: number; note_path: string | null; file_path: string | null }[];
  const update = db.prepare("UPDATE db_connections SET note_path = ?, file_path = ? WHERE id = ?");
  for (const row of rows) {
    const note = row.note_path !== null && moves.projectIds.includes(row.project_id) ? moves.rel("notes", row.project_id, row.note_path) : row.note_path;
    const file = row.file_path === null ? null : moves.abs(row.file_path);
    if (note !== row.note_path || file !== row.file_path) update.run(note, file, row.id);
  }
}
