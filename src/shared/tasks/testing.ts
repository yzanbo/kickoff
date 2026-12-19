// タスクのテストのデータ（テストからだけ使う）
import { formatTaskNumber } from "@shared/chat/chatTask";
import { parseTaskFolder, stripTaskMark } from "./names";
import type { TaskGitHubLink } from "./githubLinks";
import type { TaskReview, TaskReviewFinding, TaskReviewViewpoint } from "./reviews";
import type { TaskStepList } from "./steps";
import type { CandidateItem, PendingFolder, TaskBoard, TaskDetail, TaskProposal, TaskStep, TaskSummary } from "./types";

/** 確かめ（プロジェクト 1・タスク 1 の、まだ押されていない「つなぎ替える」（チャット 1 を）。要るものはテストが渡す） */
export function makeTaskProposal(id: number, patch: Partial<TaskProposal> = {}): TaskProposal {
  return { id, project_id: 1, task_number: 1, candidate_path: null, payload: { kind: "relink_chat", chat_id: 1 }, note: null, chat_id: null, status: "pending", created_at: "2026-12-01T00:00:00Z", resolved_at: null, ...patch };
}

/** ステップ（リスト 1 の行・印なし・チェックなし。要るものはテストが渡す） */
export function makeTaskStep(id: number, text: string, patch: Partial<TaskStep> = {}): TaskStep {
  return { id, text, list_id: 1, is_goal: false, checked_at: null, checked_by: null, ...patch };
}

/** ステップのリスト（実装 1・確定前。要るものはテストが渡す） */
export function makeTaskStepList(id: number, patch: Partial<TaskStepList> = {}): TaskStepList {
  return { id, kind: "impl", number: id, finding_count: null, created_at: "2026-12-01T00:00:00Z", used_at: "2026-12-01T00:00:00Z", confirmed_at: null, ...patch };
}

/** 一覧の 1 行のタスク（仕様作成・ステップなし・フォルダは「番号_名前」。要るものはテストが渡す） */
export function makeTaskSummary(number: number, patch: Partial<TaskSummary> = {}): TaskSummary {
  const name = patch.name ?? `タスク${number}`;
  return {
    number,
    name,
    folder: `${formatTaskNumber(number)}_${name}`,
    folder_missing: false,
    state: "spec_writing",
    state_changed_at: "2026-12-01T00:00:00Z",
    cancel_reason: null,
    steps_total: 0,
    steps_checked: 0,
    steps_list: null,
    pending_proposals: 0,
    review_completed_count: 0,
    review_started: false,
    review_back_state: null,
    open_findings_count: 0,
    total_findings_count: 0,
    fix_selected_total: 0,
    fix_selected_done: 0,
    fix_scope_open_count: 0,
    worker_chat_id: null,
    lock: null,
    cleanup_notice: null,
    ...patch,
  };
}

/** レビューの記録（実装後レビュー・番号は ID と同じ・完了済み・指摘 0 件。要るものはテストが渡す） */
export function makeTaskReview(id: number, patch: Partial<TaskReview> = {}): TaskReview {
  return {
    id,
    side: "impl",
    review_number: id,
    status: "completed",
    workplace_kind: "main",
    worktree_path: null,
    finding_count: 0,
    started_at: "2026-12-01T00:00:00Z",
    completed_at: "2026-12-01T01:00:00Z",
    ...patch,
  };
}

/** レビューの観点（レビュー 1 の、コードの部分・チェックなし。要るものはテストが渡す） */
export function makeTaskReviewViewpoint(id: number, text: string, patch: Partial<TaskReviewViewpoint> = {}): TaskReviewViewpoint {
  return { id, review_id: 1, part: "code", text, checked_at: null, checked_by: null, ...patch };
}

/** レビュー指摘（実装後レビュー 1 回目の報告・コードの部分・AI に任せてよい・未対応・☑ なし。要るものはテストが渡す） */
export function makeTaskReviewFinding(id: number, title: string, patch: Partial<TaskReviewFinding> = {}): TaskReviewFinding {
  return {
    id,
    first_review_id: 1,
    first_review_side: "impl",
    first_review_number: 1,
    title,
    body: "",
    evidence: null,
    side: "impl",
    part: "code",
    status: "open",
    resolution: null,
    selected_for_fix: false,
    needs_human: false,
    question: null,
    options: null,
    skip_reason: null,
    answer: null,
    created_by: "ai",
    updated_by: "ai",
    created_at: "2026-12-01T00:30:00Z",
    updated_at: "2026-12-01T00:30:00Z",
    entries: [{ id: id * 10, review_id: 1, review_side: "impl", review_number: 1, kind: "reported", note: null, actor: "ai", created_at: "2026-12-01T00:30:00Z" }],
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

/** GitHub PR・Issue の紐づけ（テスト用） */
export function makeTaskGitHubLink(id: number, patch: Partial<TaskGitHubLink> = {}): TaskGitHubLink {
  return {
    id,
    host: "github.com",
    repo: "owner/repo",
    kind: "pr",
    number: id,
    url: `https://github.com/owner/repo/pull/${id}`,
    created_at: "2026-12-01T00:00:00Z",
    ...patch,
  };
}

/** 1 件の画面（ステップ・参考資料・確かめ・記録なし。要るものはテストが渡す） */
export function makeTaskDetail(number: number, patch: Partial<TaskDetail> = {}): TaskDetail {
  return {
    task: makeTaskSummary(number),
    step_lists: [],
    steps: [],
    reviews: [],
    viewpoints: [],
    findings: [],
    github_links: [],
    refs: [],
    chats: [],
    proposals: [],
    events: [],
    impl_workplace: { kind: "main", recorded: false },
    ...patch,
  };
}

/** ツールパネルの一覧（「タスク/」がある・空） */
export function makeTaskBoard(patch: Partial<TaskBoard> = {}): TaskBoard {
  return { exists: true, tasks: [], candidates: [], candidate_headings: [], pending: [], ...patch };
}

/** 取り込み待ち（番号・名前・印はフォルダの名前から読む。控え・チャットなし。要るものはテストが渡す） */
export function makePendingFolder(folder: string, patch: Partial<PendingFolder> = {}): PendingFolder {
  const parsed = parseTaskFolder(folder);
  const { name, mark } = stripTaskMark(parsed?.name ?? folder);
  return { folder, number: parsed?.number ?? 1, name, mark, backup: null, backup_problem: null, duplicate: false, chats: [], ...patch };
}
