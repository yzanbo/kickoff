// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves, TextMoves } from "@shared/foundation/pathMoves";
import type { ProjectReference } from "@shared/projects/types";

/** 参照フォルダ（どのプロジェクトも、ほかのプロジェクトのノートのフォルダを指せる） */
export function moveProjectPaths(db: DatabaseSync, moves: PathMoves): void {
  for (const row of db.prepare("SELECT id, reference_paths FROM projects").all() as { id: number; reference_paths: string }[]) {
    const refs = JSON.parse(row.reference_paths) as ProjectReference[];
    const next = JSON.stringify(refs.map((r) => ({ ...r, path: moves.abs(r.path) })));
    if (next !== JSON.stringify(refs)) db.prepare("UPDATE projects SET reference_paths = ? WHERE id = ?").run(next, row.id);
  }
}

/** 圧縮の指示（プロジェクトごとのもの） */
export function rewriteProjectTexts(db: DatabaseSync, moves: TextMoves): void {
  for (const row of db.prepare("SELECT id, pre_compact_prompt AS pre, post_compact_prompt AS post FROM projects").all() as { id: number; pre: string | null; post: string | null }[]) {
    const [pre, post] = [row.pre, row.post].map((text) => text && moves.text(row.id, text));
    if (pre !== row.pre || post !== row.post) db.prepare("UPDATE projects SET pre_compact_prompt = ?, post_compact_prompt = ? WHERE id = ?").run(pre, post, row.id);
  }
}
