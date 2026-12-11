// タスクのテストのデータ（テストからだけ使う）
import { formatTaskNumber } from "@shared/chat/chatTask";
import { parseTaskFolder, stripTaskMark } from "./names";
import type { CandidateItem, PendingFolder, TaskBoard, TaskDetail, TaskProposal, TaskStep, TaskSummary } from "./types";

/** 確かめ（プロジェクト 1・タスク 1 の、まだ押されていない「完了にする」。要るものはテストが渡す） */
export function makeTaskProposal(id: number, patch: Partial<TaskProposal> = {}): TaskProposal {
  return { id, project_id: 1, task_number: 1, candidate_path: null, payload: { kind: "done" }, note: null, chat_id: null, status: "pending", created_at: "2026-12-01T00:00:00Z", resolved_at: null, ...patch };
}

/** ステップ（1 回目の実行のリスト・チェックなし。要るものはテストが渡す） */
export function makeTaskStep(id: number, text: string, patch: Partial<TaskStep> = {}): TaskStep {
  return { id, text, round: 1, kind: "run", checked_at: null, checked_by: null, ...patch };
}

/** 一覧の 1 行のタスク（検討中・ステップなし・フォルダは「番号_名前」。要るものはテストが渡す） */
export function makeTaskSummary(number: number, patch: Partial<TaskSummary> = {}): TaskSummary {
  const name = patch.name ?? `タスク${number}`;
  return {
    number,
    name,
    folder: `${formatTaskNumber(number)}_${name}`,
    folder_missing: false,
    state: "considering",
    state_changed_at: "2026-12-01T00:00:00Z",
    cancel_reason: null,
    steps_confirmed_at: null,
    round: 1,
    steps_total: 0,
    steps_checked: 0,
    pending_proposals: 0,
    fix_count: 0,
    ...patch,
  };
}

/** タスク候補（まだ完了・取消にしていない。名前と見出しは path から読む。記録なし = ファイルを直に置いたもの） */
export function makeCandidateItem(path: string, patch: Partial<CandidateItem> = {}): CandidateItem {
  const slash = path.lastIndexOf("/");
  return {
    path,
    name: path.slice(slash + 1).replace(/\.md$/, ""),
    heading: slash > 0 ? path.slice(0, slash) : null,
    state: "open",
    state_changed_at: null,
    cancel_reason: null,
    pending_proposals: 0,
    added_by: null,
    events: [],
    ...patch,
  };
}

/** 1 件の画面（ステップ・参考資料・確かめ・記録なし。要るものはテストが渡す） */
export function makeTaskDetail(number: number, patch: Partial<TaskDetail> = {}): TaskDetail {
  return { task: makeTaskSummary(number), steps: [], refs: [], chats: [], proposals: [], events: [], ...patch };
}

/** ツールパネルの一覧（「タスク/」がある・空） */
export function makeTaskBoard(patch: Partial<TaskBoard> = {}): TaskBoard {
  return { exists: true, tasks: [], candidates: [], candidate_headings: [], pending: [], ...patch };
}

/** 取り込み待ち（番号・名前・印はフォルダの名前から読む。控え・チャットなし。要るものはテストが渡す） */
export function makePendingFolder(folder: string, patch: Partial<PendingFolder> = {}): PendingFolder {
  const parsed = parseTaskFolder(folder);
  const { name, mark } = stripTaskMark(parsed?.name ?? folder);
  return { folder, number: parsed?.number ?? 1, name, mark, backup: null, duplicate: false, chats: [], ...patch };
}
