// タスクの機能の表の定義（行と型を変える。版の SQL は ./schema.ts）
import { col, table } from "@/foundation/core/db/table";
import type { TaskGitHubLinkKind } from "@shared/tasks/githubLinks";
import type { TaskBranchPrefix } from "@shared/tasks/branches";
import type { FindingEntryKind, FindingStatus, ReviewPart, ReviewSide, ReviewStatus, ReviewWorkplaceKind } from "@shared/tasks/reviews";
import type { StepListKind } from "@shared/tasks/steps";
import type { Actor, CandidateEventDetail, CandidateState, ProposalPayload, ProposalStatus, TaskEventDetail, TaskRefKind } from "@shared/tasks/types";
import type { TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { TaskState } from "@shared/chat/chatTask";

/** タスク（番号はプロジェクトの中で 1 つ。名前は持たない） */
export const tasksTable = table(
  "tasks",
  {
    id: col.int(),
    project_id: col.int(),
    number: col.int(),
    folder: col.text(),
    state: col.text<TaskState>(),
    cancel_reason: col.text().nullable(),
    impl_workplace_kind: col.text<TaskWorkplaceKind>().nullable(),
    impl_worktree_path: col.text().nullable(),
    state_changed_at: col.time(),
    created_at: col.time(),
    updated_at: col.time(),
  },
  { order: "number", touch: "updated_at" },
);

/** ステップ（並びはタスクごと・0 始まり。リストはその中から選んで読むので、並びはタスクの中で 1 本のままでよい） */
export const taskStepsTable = table(
  "task_steps",
  {
    id: col.int(),
    task_id: col.int(),
    list_id: col.int(),
    text: col.text(),
    position: col.int(),
    is_goal: col.bool(),
    checked_at: col.time().nullable(),
    checked_by: col.text<Actor>().nullable(),
  },
  { order: "position, id", position: { column: "position", base: 0, group: "task_id" } },
);

/** ステップのリスト（実装 N・直し N。ID の順が作った順で、いちばん大きいものが、いまのリスト） */
export const taskStepListsTable = table(
  "task_step_lists",
  {
    id: col.int(),
    task_id: col.int(),
    kind: col.text<StepListKind>(),
    number: col.int(),
    finding_count: col.int().nullable(),
    created_at: col.time(),
    used_at: col.time(),
    confirmed_at: col.time().nullable(),
  },
  { order: "id" },
);

/** 参考資料（並びはタスクごと・0 始まり） */
export const taskRefsTable = table(
  "task_refs",
  { id: col.int(), task_id: col.int(), kind: col.text<TaskRefKind>(), target: col.text(), memo: col.text().nullable(), position: col.int() },
  { order: "position, id", position: { column: "position", base: 0, group: "task_id" } },
);

/** チャットとタスクのつながり（チャットごとに 1 行。task_id が null = 親からの引き継ぎを外した） */
export const taskChatsTable = table(
  "task_chats",
  { chat_id: col.int(), task_id: col.int().nullable(), linked_by: col.text<Actor>(), linked_at: col.time() },
  { key: "chat_id", order: "chat_id" },
);

/** タスクの記録（古い順。detail は種類より後ろの中身） */
export const taskEventsTable = table(
  "task_events",
  { id: col.int(), task_id: col.int(), kind: col.text<TaskEventDetail["kind"]>(), actor: col.text<Actor>(), detail: col.json<Record<string, unknown>>(), created_at: col.time() },
  { order: "id" },
);

/** AI が出した確かめ（payload は種類より後ろの中身。タスクかタスク候補のどちらか） */
export const taskProposalsTable = table(
  "task_proposals",
  {
    id: col.int(),
    project_id: col.int(),
    task_id: col.int().nullable(),
    candidate_path: col.text().nullable(),
    kind: col.text<ProposalPayload["kind"]>(),
    payload: col.json<Record<string, unknown>>(),
    note: col.text().nullable(),
    chat_id: col.int().nullable(),
    status: col.text<ProposalStatus>(),
    created_at: col.time(),
    resolved_at: col.time().nullable(),
  },
  { order: "id" },
);

/** 完了・取消にした（戻した）タスク候補 */
export const candidateItemsTable = table(
  "candidate_items",
  { id: col.int(), project_id: col.int(), path: col.text(), state: col.text<CandidateState>(), cancel_reason: col.text().nullable(), state_changed_at: col.time() },
  { order: "path" },
);

/** タスク候補の記録（古い順。detail は種類より後ろの中身） */
export const candidateEventsTable = table(
  "candidate_events",
  {
    id: col.int(),
    project_id: col.int(),
    path: col.text(),
    kind: col.text<CandidateEventDetail["kind"]>(),
    actor: col.text<Actor>(),
    detail: col.json<Record<string, unknown>>(),
    created_at: col.time(),
  },
  { order: "id" },
);

/** レビューの記録（番号は側ごとに 1 から。ID の順が始めた順） */
export const taskReviewsTable = table(
  "task_reviews",
  {
    id: col.int(),
    task_id: col.int(),
    side: col.text<ReviewSide>(),
    review_number: col.int(),
    status: col.text<ReviewStatus>(),
    workplace_kind: col.text<ReviewWorkplaceKind>().nullable(),
    worktree_path: col.text().nullable(),
    snapshot: col.text().nullable(),
    finding_count: col.int().nullable(),
    started_at: col.time(),
    completed_at: col.time().nullable(),
  },
  { order: "id" },
);

/** レビューの観点（並びはレビューごと・0 始まり） */
export const taskReviewViewpointsTable = table(
  "task_review_viewpoints",
  {
    id: col.int(),
    task_id: col.int(),
    review_id: col.int(),
    part: col.text<ReviewPart>().nullable(),
    text: col.text(),
    position: col.int(),
    checked_at: col.time().nullable(),
    checked_by: col.text<Actor>().nullable(),
    created_at: col.time(),
  },
  { order: "review_id, position, id", position: { column: "position", base: 0, group: "review_id" } },
);

/** レビュー指摘（タスクに属する問題 1 件） */
export const taskReviewFindingsTable = table(
  "task_review_findings",
  {
    id: col.int(),
    task_id: col.int(),
    first_review_id: col.int().nullable(),
    title: col.text(),
    body: col.text(),
    evidence: col.text().nullable(),
    status: col.text<FindingStatus>(),
    resolution: col.text().nullable(),
    selected_for_fix: col.bool(),
    created_by: col.text<Actor>(),
    updated_by: col.text<Actor>(),
    created_at: col.time(),
    updated_at: col.time(),
  },
  { order: "id", touch: "updated_at" },
);

/** レビュー指摘の経緯と各回での報告（古い順） */
export const taskReviewFindingEntriesTable = table(
  "task_review_finding_entries",
  {
    id: col.int(),
    task_id: col.int(),
    finding_id: col.int(),
    review_id: col.int().nullable(),
    kind: col.text<FindingEntryKind>(),
    note: col.text().nullable(),
    actor: col.text<Actor>(),
    created_at: col.time(),
  },
  { order: "id" },
);

/** タスクに紐づけた GitHub の PR・Issue（並びはタスクごと・0 始まり） */
export const taskGitHubLinksTable = table(
  "task_github_links",
  {
    id: col.int(),
    task_id: col.int(),
    host: col.text(),
    repo: col.text(),
    repo_key: col.text(),
    kind: col.text<TaskGitHubLinkKind>(),
    number: col.int(),
    url: col.text(),
    position: col.int(),
    created_at: col.time(),
  },
  { order: "position, id", position: { column: "position", base: 0, group: "task_id" } },
);

/** プロジェクトごとのブランチ名接頭辞の固定設定（未設定プロジェクトは行を持たず既定値を返す） */
export const taskBranchSettingsTable = table(
  "task_branch_settings",
  {
    project_id: col.int(),
    default_prefix: col.text<TaskBranchPrefix>().nullable(),
    ai_can_edit_prefix: col.bool(),
    updated_at: col.time(),
  },
  { key: "project_id", order: "project_id", touch: "updated_at" },
);
