// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { PathMoves, TextMoves } from "@shared/foundation/pathMoves";
import { isClosedState, type TaskState } from "@shared/chat/chatTask";
import type { QueueGateMeta } from "@shared/chat/types";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import { requestMarkOf } from "./requestMark";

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

/** そのプロジェクトのタスクのフォルダの名前（フォルダが見つからないときに、動かすものがないのか、見失っているのかを分ける） */
export const taskFolders = (db: DatabaseSync, projectId: number): string[] => (db.prepare("SELECT folder FROM tasks WHERE project_id = ?").all(projectId) as { folder: string }[]).map((r) => r.folder);

/** 完了・取消にしたタスク候補の行があるか（ほかの候補は、DB に行がない） */
export const hasClosedCandidates = (db: DatabaseSync, projectId: number): boolean => db.prepare("SELECT 1 FROM candidate_items WHERE project_id = ? LIMIT 1").get(projectId) !== undefined;

/** 文を持つ、タスクの下の表と列 */
const TEXT_COLUMNS = [
  { table: "task_steps", columns: ["text"] },
  { table: "task_review_viewpoints", columns: ["text"] },
  { table: "task_review_findings", columns: ["title", "body", "evidence", "resolution", "question", "skip_reason", "answer_text"] },
  { table: "task_refs", columns: ["memo"] },
  { table: "task_waits", columns: ["reason"] },
] as const;

const mapStrings = (value: unknown, edit: (text: string) => string): unknown => {
  if (typeof value === "string") return edit(value);
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, edit));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, edit)]));
  return value;
};

/** 頼み方の文と、進行中のタスクのステップ・指摘・観点・参考資料のメモ・完了待ちの理由・頼むボタンへ戻した文（終えたタスクの文と、指摘の経緯は、そのときの記録なので変えない） */
export function rewriteTaskTexts(db: DatabaseSync, moves: TextMoves): void {
  for (const row of db.prepare("SELECT project_id, kind, text FROM task_prompts").all() as { project_id: number; kind: string; text: string }[]) {
    const next = moves.prompt(row.project_id, row.text);
    if (next !== row.text) db.prepare("UPDATE task_prompts SET text = ? WHERE project_id = ? AND kind = ?").run(next, row.project_id, row.kind);
  }
  for (const task of db.prepare("SELECT id, project_id, folder, state FROM tasks").all() as { id: number; project_id: number; folder: string; state: TaskState }[]) {
    if (isClosedState(task.state) || moves.keepsOldNames(taskFolderPath(task.folder))) continue;
    const edit = (text: string) => moves.text(task.project_id, text);
    for (const { table, columns } of TEXT_COLUMNS) {
      for (const column of columns) {
        for (const row of db.prepare(`SELECT id, ${column} AS text FROM ${table} WHERE task_id = ? AND ${column} IS NOT NULL`).all(task.id) as { id: number; text: string }[]) {
          const next = edit(row.text);
          if (next !== row.text) db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(next, row.id);
        }
      }
    }
    for (const row of db.prepare("SELECT kind, body FROM task_start_drafts WHERE task_id = ?").all(task.id) as { kind: string; body: string }[]) {
      const draft = JSON.parse(row.body) as TaskStartDraft;
      const text = draft.text === null ? null : moves.prompt(task.project_id, draft.text);
      if (text !== draft.text) db.prepare("UPDATE task_start_drafts SET body = ? WHERE task_id = ? AND kind = ?").run(JSON.stringify({ ...draft, text }), task.id, row.kind);
    }
    for (const row of db.prepare("SELECT id, options FROM task_review_findings WHERE task_id = ? AND options IS NOT NULL").all(task.id) as { id: number; options: string }[]) {
      const next = JSON.stringify(mapStrings(JSON.parse(row.options), edit));
      if (next !== JSON.stringify(JSON.parse(row.options))) db.prepare("UPDATE task_review_findings SET options = ? WHERE id = ?").run(next, row.id);
    }
  }
}

/** 送信待ちの行に付いた依頼の印のうち、予約を取りやめたらポップオーバーへ戻す文を直す（ほかの印・戻す文がないものはそのまま） */
export function rewriteRequestGate(gate: QueueGateMeta, edit: (text: string) => string): QueueGateMeta {
  const reserved = requestMarkOf({ gate })?.reserved;
  const text = reserved?.draft?.text ?? null;
  return reserved?.draft && text !== null ? { ...gate, payload: { ...gate.payload, reserved: { ...reserved, draft: { ...reserved.draft, text: edit(text) } } } } : gate;
}
