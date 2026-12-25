// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves } from "@shared/foundation/pathMoves";

/** 参考資料 1 件の、いまの場所（file は作業場所からの相対なので、ノートのフォルダが本体の中にあるときだけ変わる） */
function movedTarget(moves: PathMoves, projectId: number, repoPath: string, kind: string, target: string): string {
  if (kind === "note") return moves.rel("notes", projectId, target);
  if (kind !== "file") return target;
  const abs = path.join(repoPath, target);
  const to = moves.abs(abs);
  return to === abs ? target : path.relative(repoPath, to);
}

/** 参考資料（フォルダの名前と、タスク候補のパスは、置き場より下だけを持つので変わらない）。repoOf はプロジェクトの本体 */
export function moveTaskPaths(db: DatabaseSync, moves: PathMoves, repoOf: (projectId: number) => string): void {
  const update = db.prepare("UPDATE task_refs SET target = ? WHERE id = ?");
  for (const projectId of moves.projectIds) {
    const rows = db.prepare("SELECT r.id, r.kind, r.target FROM task_refs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ?").all(projectId) as { id: number; kind: string; target: string }[];
    for (const row of rows) {
      const to = movedTarget(moves, projectId, repoOf(projectId), row.kind, row.target);
      if (to !== row.target) update.run(to, row.id);
    }
  }
}

/** タスクの控え（.kickoff-task.json）の参考資料を直した中身（変わらない・読めないなら null）。形は変えず、書き方は backup.ts と同じにする */
export function movedTaskBackup(text: string, moves: PathMoves, projectId: number, repoPath: string): string | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const refs = (json as { refs?: unknown } | null)?.refs;
  if (!Array.isArray(refs)) return null;
  let changed = false;
  for (const ref of refs as { kind?: unknown; target?: unknown }[]) {
    if (typeof ref?.kind !== "string" || typeof ref.target !== "string") continue;
    const to = movedTarget(moves, projectId, repoPath, ref.kind, ref.target);
    if (to === ref.target) continue;
    ref.target = to;
    changed = true;
  }
  return changed ? `${JSON.stringify(json, null, 2)}\n` : null;
}

/** そのプロジェクトにタスクがあるか（フォルダが見つからないときに、動かすものがないのか、見失っているのかを分ける） */
export const hasTasks = (db: DatabaseSync, projectId: number): boolean => db.prepare("SELECT 1 FROM tasks WHERE project_id = ? LIMIT 1").get(projectId) !== undefined;
