import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";
import type { TaskGitHubLinkKind } from "@shared/tasks/githubLinks";
import type { TaskBranchPrefix } from "@shared/tasks/branches";
import type { FindingEntryKind, FindingStatus, ReviewStatus, ReviewWorkplaceKind } from "@shared/tasks/reviews";
import type { StepKind } from "@shared/tasks/steps";
import type { Actor, CandidateEventDetail, CandidateState, ProposalPayload, ProposalStatus, TaskEventDetail, TaskRefKind } from "@shared/tasks/types";
import type { TaskWorkplaceKind } from "@shared/tasks/workplace";
import type { TaskState } from "@shared/chat/chatTask";

/**
 * タスク（v9）。フォルダ（ノートのフォルダの「タスク/番号_名前」）は資料の置き場で、ここは管理の情報だけを持つ（名前はフォルダの名前から読む）。
 * - task_numbers: プロジェクトごとの次の番号（使った番号は使い直さないので、消しても戻さない）
 * - tasks.folder: 最後に分かったフォルダの名前（タスクの置き場の直下。名前を変えられても控えの番号で見つけ直して書き直す）
 * - task_chats: 1 つのチャットがつながるタスクは 1 つ（チャットが主キー）。task_id が NULL の行は「親からの引き継ぎを外した」子チャット
 * - task_proposals: AI が出した確かめ（タスクかタスク候補のどちらか）。押されるまで AI を待たせず、終えても残す
 * - inbox_items（v14 で candidate_items）: 完了・取消にした（戻した）タスク候補だけ。行のない候補は、まだ完了・取消にしていない
 * 状態・種類の値の一覧は CHECK にしない（増やすと表を作り直すため）
 */
export const TASKS_SCHEMA_V9 = `
CREATE TABLE task_numbers (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  next_number INTEGER NOT NULL CHECK (next_number >= 1)
) STRICT;
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number >= 1),
  folder TEXT NOT NULL CHECK (folder <> ''),
  state TEXT NOT NULL,
  cancel_reason TEXT CHECK (cancel_reason <> ''),
  steps_confirmed_at TEXT,
  state_changed_at TEXT NOT NULL DEFAULT (${NOW}),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  updated_at TEXT NOT NULL DEFAULT (${NOW}),
  UNIQUE (project_id, number)
) STRICT;
CREATE TABLE task_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (text <> ''),
  position INTEGER NOT NULL,
  checked_at TEXT,
  checked_by TEXT,
  CHECK ((checked_at IS NULL) = (checked_by IS NULL))
) STRICT;
CREATE INDEX idx_task_steps_task ON task_steps(task_id, position);
CREATE TABLE task_refs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  target TEXT NOT NULL CHECK (target <> ''),
  memo TEXT CHECK (memo <> ''),
  position INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_task_refs_task ON task_refs(task_id, position);
CREATE TABLE task_chats (
  chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  linked_by TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_task_chats_task ON task_chats(task_id);
CREATE TABLE task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  detail TEXT NOT NULL CHECK (json_valid(detail) AND json_type(detail) = 'object'),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_task_events_task ON task_events(task_id, id);
CREATE TABLE task_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  inbox_path TEXT CHECK (inbox_path <> ''),
  kind TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  note TEXT CHECK (note <> ''),
  chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  resolved_at TEXT,
  CHECK ((task_id IS NULL) <> (inbox_path IS NULL))
) STRICT;
CREATE INDEX idx_task_proposals_task ON task_proposals(task_id, status);
CREATE INDEX idx_task_proposals_project ON task_proposals(project_id, status);
CREATE TABLE inbox_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL CHECK (path <> ''),
  state TEXT NOT NULL,
  cancel_reason TEXT CHECK (cancel_reason <> ''),
  state_changed_at TEXT NOT NULL DEFAULT (${NOW}),
  UNIQUE (project_id, path)
) STRICT;
CREATE TABLE task_prompts (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL CHECK (text <> ''),
  PRIMARY KEY (project_id, kind)
) STRICT;
`;

/**
 * タスク候補の記録（v10）。Kickoff の操作（「＋」・ノートの一覧・AI のツールなど。人か AI かはノートの操作の知らせの by）で入れた・名前や見出しを
 * 変えたときだけ残す（外（Finder・エディタ・AI のファイルの書き込み）で置いた・変えたものは残さない）。path はいまのタスク候補のフォルダからの相対パスで、
 * inbox_items と同じく候補に付いていき、タスク候補のフォルダから出ると消える（タスク化したときは task_events へ写す）。detail の中のパスは、そのときのもの
 */
export const TASKS_SCHEMA_V10 = `
CREATE TABLE inbox_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL CHECK (path <> ''),
  kind TEXT NOT NULL,
  actor TEXT NOT NULL,
  detail TEXT NOT NULL CHECK (json_valid(detail) AND json_type(detail) = 'object'),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_inbox_events_path ON inbox_events(project_id, path, id);
`;

/**
 * 前の呼び名の受け箱（inbox）をタスク候補と呼び直す（v14）。表・列・索引・種類の値の名前を candidate にそろえ、中身と記録は引き継ぐ（行は置き場からの相対パスで持つので、
 * パスは書き直さない）。記録の中身の from_inbox（タスクを作ったときの元の候補）と、確かめの結果の記録の proposal（確かめの種類）も新しい名前へ
 */
export const TASKS_SCHEMA_V14 = `
ALTER TABLE inbox_items RENAME TO candidate_items;
ALTER TABLE inbox_events RENAME TO candidate_events;
DROP INDEX idx_inbox_events_path;
CREATE INDEX idx_candidate_events_path ON candidate_events(project_id, path, id);
ALTER TABLE task_proposals RENAME COLUMN inbox_path TO candidate_path;
UPDATE task_proposals SET kind = 'candidate_done' WHERE kind = 'inbox_done';
UPDATE task_proposals SET kind = 'candidate_cancel' WHERE kind = 'inbox_cancel';
UPDATE task_events SET kind = 'candidate_added' WHERE kind = 'inbox_added';
UPDATE task_events SET kind = 'candidate_moved' WHERE kind = 'inbox_moved';
UPDATE task_events SET detail = json_remove(json_set(detail, '$.from_candidate', json_extract(detail, '$.from_inbox')), '$.from_inbox')
  WHERE kind = 'created' AND json_type(detail, '$.from_inbox') IS NOT NULL;
UPDATE task_events SET detail = json_set(detail, '$.proposal', 'candidate_done') WHERE kind = 'proposal' AND json_extract(detail, '$.proposal') = 'inbox_done';
UPDATE task_events SET detail = json_set(detail, '$.proposal', 'candidate_cancel') WHERE kind = 'proposal' AND json_extract(detail, '$.proposal') = 'inbox_cancel';
`;

/**
 * 状態にレビュー待ち・レビュー中・確認待ちを足した（v15。値の一覧は CHECK にしていないので表は作り直さない）。完了にするのは人だけになり、
 * 完了から戻すのは AI が聞かずにできるので、まだ押されていない完了の確かめと、完了のタスクを戻す確かめは「済んでいます」にする
 */
export const TASKS_SCHEMA_V15 = `
UPDATE task_proposals SET status = 'stale', resolved_at = ${NOW}
  WHERE status = 'pending' AND (kind = 'done' OR (kind = 'restore' AND task_id IN (SELECT id FROM tasks WHERE state = 'done')));
`;

/**
 * ステップを回ごと・2 つのリスト（実行・レビュー）に分けた（v16）。tasks.round はいまの回で、直しで検討中へ戻すたびに増える（新しい回は空から始まり、
 * 前の回のステップは残す）。回はステップがなくても進むので、ステップの最大からは読まずに持つ。いまあるステップは 1 回目の実行のリストに入れる
 */
export const TASKS_SCHEMA_V16 = `
ALTER TABLE tasks ADD COLUMN round INTEGER NOT NULL DEFAULT 1 CHECK (round >= 1);
ALTER TABLE task_steps ADD COLUMN round INTEGER NOT NULL DEFAULT 1 CHECK (round >= 1);
ALTER TABLE task_steps ADD COLUMN kind TEXT NOT NULL DEFAULT 'run';
`;

/**
 * レビューの回・指摘・経緯と修正後の再レビュー要否を足した（v21）。
 * 既存の task_events の reviewing → confirming から完了したレビューの回を引き継ぎ（指摘数と作業場所は NULL）、
 * 移行時点でレビュー中のタスクには進行中の回を 1 つ作る（完了回数は増やさない）
 */
export const TASKS_SCHEMA_V21 = `
ALTER TABLE tasks ADD COLUMN needs_re_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_re_review IN (0, 1));
CREATE TABLE task_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  review_number INTEGER NOT NULL CHECK (review_number >= 1),
  impl_round INTEGER NOT NULL CHECK (impl_round >= 1),
  status TEXT NOT NULL,
  workplace_kind TEXT,
  worktree_path TEXT CHECK (worktree_path <> ''),
  finding_count INTEGER CHECK (finding_count >= 0),
  started_at TEXT NOT NULL DEFAULT (${NOW}),
  completed_at TEXT,
  UNIQUE (task_id, review_number),
  CHECK (workplace_kind IS NOT 'worktree' OR worktree_path IS NOT NULL),
  CHECK (workplace_kind IS 'worktree' OR worktree_path IS NULL)
) STRICT;
CREATE INDEX idx_task_reviews_task ON task_reviews(task_id, review_number);
CREATE TABLE task_review_findings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  first_review_id INTEGER REFERENCES task_reviews(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (title <> ''),
  body TEXT NOT NULL DEFAULT '',
  evidence TEXT CHECK (evidence <> ''),
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT CHECK (resolution <> ''),
  selected_for_fix INTEGER NOT NULL DEFAULT 0 CHECK (selected_for_fix IN (0, 1)),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  updated_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_task_review_findings_task ON task_review_findings(task_id, id);
CREATE TABLE task_review_finding_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  finding_id INTEGER NOT NULL REFERENCES task_review_findings(id) ON DELETE CASCADE,
  review_id INTEGER REFERENCES task_reviews(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  note TEXT CHECK (note <> ''),
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_task_review_finding_entries_finding ON task_review_finding_entries(finding_id, id);
CREATE INDEX idx_task_review_finding_entries_review ON task_review_finding_entries(review_id, id);
INSERT INTO task_reviews (task_id, review_number, impl_round, status, workplace_kind, worktree_path, finding_count, started_at, completed_at)
SELECT
  e.task_id,
  ROW_NUMBER() OVER (PARTITION BY e.task_id ORDER BY e.id),
  MIN(
    t.round,
    1 + (
      SELECT COUNT(*) FROM task_events e2
      WHERE e2.task_id = e.task_id
        AND e2.id < e.id
        AND e2.kind = 'state'
        AND json_extract(e2.detail, '$.to') = 'considering'
        AND json_extract(e2.detail, '$.from') <> 'cancelled'
    )
  ),
  'completed',
  NULL,
  NULL,
  NULL,
  e.created_at,
  e.created_at
FROM task_events e
JOIN tasks t ON t.id = e.task_id
WHERE e.kind = 'state'
  AND json_extract(e.detail, '$.from') = 'reviewing'
  AND json_extract(e.detail, '$.to') = 'confirming'
ORDER BY e.task_id, e.id;
INSERT INTO task_reviews (task_id, review_number, impl_round, status, workplace_kind, worktree_path, finding_count, started_at, completed_at)
SELECT
  t.id,
  COALESCE((SELECT MAX(r.review_number) FROM task_reviews r WHERE r.task_id = t.id), 0) + 1,
  t.round,
  'in_progress',
  NULL,
  NULL,
  NULL,
  t.state_changed_at,
  NULL
FROM tasks t
WHERE t.state = 'reviewing';
`;

/** タスクに複数の GitHub PR・Issue を紐づける表（v22）。ホスト・リポジトリ（小文字化キー）・種類・番号で重複を防ぐ */
export const TASKS_SCHEMA_V22 = `
CREATE TABLE task_github_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  host TEXT NOT NULL CHECK (host <> ''),
  repo TEXT NOT NULL CHECK (repo <> ''),
  repo_key TEXT NOT NULL CHECK (repo_key <> ''),
  kind TEXT NOT NULL,
  number INTEGER NOT NULL CHECK (number >= 1),
  url TEXT NOT NULL CHECK (url <> ''),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  UNIQUE (task_id, host, repo_key, kind, number)
) STRICT;
CREATE INDEX idx_task_github_links_task ON task_github_links(task_id, position, id);
`;

/**
 * タスクの実装作業場所とプロジェクトごとのブランチ名接頭辞既定の表（v23）。
 * 種類とパスの組（task_reviews と同じ）は、2 本目の列を足すときに付ける（1 本目の列がもうあるので、列の CHECK から読める）
 */
export const TASKS_SCHEMA_V23 = `
ALTER TABLE tasks ADD COLUMN impl_workplace_kind TEXT;
ALTER TABLE tasks ADD COLUMN impl_worktree_path TEXT CHECK (impl_worktree_path <> '')
  CHECK (impl_workplace_kind IS NOT 'worktree' OR impl_worktree_path IS NOT NULL)
  CHECK (impl_workplace_kind IS 'worktree' OR impl_worktree_path IS NULL);
CREATE TABLE task_branch_settings (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  default_prefix TEXT CHECK (default_prefix <> ''),
  ai_can_edit_prefix INTEGER NOT NULL DEFAULT 1 CHECK (ai_can_edit_prefix IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
`;

/** 古い 9 個の状態を 16 個へ割り当てる式（v24。移行は書き換えないので @shared/tasks/legacyStates.ts とは別に固定する。ほかの値はそのまま） */
const legacyStateSql = (value: string) =>
  `CASE ${value} WHEN 'considering' THEN 'spec_writing' WHEN 'ready' THEN 'impl_waiting' WHEN 'running' THEN 'implementing'` +
  ` WHEN 'review_waiting' THEN 'impl_review_waiting' WHEN 'reviewing' THEN 'impl_reviewing' WHEN 'confirming' THEN 'impl_review_checking'` +
  ` WHEN 'review_fixing' THEN 'impl_review_fixing' ELSE ${value} END`;

/**
 * タスクの状態を 16 個に入れ替え、再レビューが要るレビュー待ち（needs_re_review）を実装後レビュー修正済みへ写して列を消す（v24）。
 * 記録の状態の行は、レビュー指摘修正中から入ったレビュー待ちを実装後レビュー修正済みとして読む（historyFromLegacy と同じ）。
 * 出た側は 1 つ前の状態の行の古い値で見分けるので、その行を書き換える前（この順）に流す
 */
export const TASKS_SCHEMA_V24 = `
UPDATE task_events SET detail = json_set(detail, '$.from', 'impl_review_fixed')
WHERE kind = 'state' AND json_extract(detail, '$.from') = 'review_waiting'
  AND (SELECT json_extract(p.detail, '$.from') || '>' || json_extract(p.detail, '$.to') FROM task_events p
       WHERE p.task_id = task_events.task_id AND p.kind = 'state' AND p.id < task_events.id ORDER BY p.id DESC LIMIT 1) = 'review_fixing>review_waiting';
UPDATE task_events SET detail = json_set(detail, '$.to', 'impl_review_fixed')
WHERE kind = 'state' AND json_extract(detail, '$.from') = 'review_fixing' AND json_extract(detail, '$.to') = 'review_waiting';
UPDATE task_events SET detail = json_set(detail, '$.from', ${legacyStateSql("json_extract(detail, '$.from')")}, '$.to', ${legacyStateSql("json_extract(detail, '$.to')")})
WHERE kind = 'state';
UPDATE tasks SET state = CASE WHEN state = 'review_waiting' AND needs_re_review = 1 THEN 'impl_review_fixed' ELSE ${legacyStateSql("state")} END;
ALTER TABLE tasks DROP COLUMN needs_re_review;
`;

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
    steps_confirmed_at: col.time().nullable(),
    round: col.int(),
    impl_workplace_kind: col.text<TaskWorkplaceKind>().nullable(),
    impl_worktree_path: col.text().nullable(),
    state_changed_at: col.time(),
    created_at: col.time(),
    updated_at: col.time(),
  },
  { order: "number", touch: "updated_at" },
);

/** ステップ（並びはタスクごと・0 始まり。回とリストはその中から選んで読むので、並びはタスクの中で 1 本のままでよい） */
export const taskStepsTable = table(
  "task_steps",
  {
    id: col.int(),
    task_id: col.int(),
    text: col.text(),
    position: col.int(),
    round: col.int(),
    kind: col.text<StepKind>(),
    checked_at: col.time().nullable(),
    checked_by: col.text<Actor>().nullable(),
  },
  { order: "position, id", position: { column: "position", base: 0, group: "task_id" } },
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

/** レビューの回（タスクごとに 1 から連番） */
export const taskReviewsTable = table(
  "task_reviews",
  {
    id: col.int(),
    task_id: col.int(),
    review_number: col.int(),
    impl_round: col.int(),
    status: col.text<ReviewStatus>(),
    workplace_kind: col.text<ReviewWorkplaceKind>().nullable(),
    worktree_path: col.text().nullable(),
    finding_count: col.int().nullable(),
    started_at: col.time(),
    completed_at: col.time().nullable(),
  },
  { order: "review_number, id" },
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
