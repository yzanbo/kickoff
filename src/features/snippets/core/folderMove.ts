// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表の文の中のパスの書き換え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { TextMoves } from "@shared/foundation/pathMoves";

/** 定型文（1 つのプロジェクトだけで使うものは、そのプロジェクトの文として直す） */
export function rewriteSnippetTexts(db: DatabaseSync, moves: TextMoves): void {
  const update = db.prepare("UPDATE snippets SET text = ? WHERE id = ?");
  const scopes = db.prepare("SELECT project_id FROM snippet_scopes WHERE snippet_id = ?");
  for (const row of db.prepare("SELECT id, text FROM snippets").all() as { id: number; text: string }[]) {
    const owners = scopes.all(row.id) as { project_id: number | null }[];
    const next = moves.text(owners.length === 1 ? owners[0].project_id : null, row.text);
    if (next !== row.text) update.run(next, row.id);
  }
}
