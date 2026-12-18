// タスクの機能の版の SQL（src/app/core/migrations.ts が並べる）。行と型を変える表の定義（table）は ./tables.ts（版の SQL と合わせると 500 行を超えるため分ける）
import { NOW } from "@/foundation/core/db/db";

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

/** 状態にレビュー待ち・レビュー中・確認待ちを足した（v15。値の一覧は CHECK にしていないので表は作り直さない）。完了にするのは人だけになり、完了から戻すのは AI が聞かずにできるので、まだ押されていない完了の確かめと、完了のタスクを戻す確かめは「済んでいます」にする */
export const TASKS_SCHEMA_V15 = `
UPDATE task_proposals SET status = 'stale', resolved_at = ${NOW}
  WHERE status = 'pending' AND (kind = 'done' OR (kind = 'restore' AND task_id IN (SELECT id FROM tasks WHERE state = 'done')));
`;

/** ステップを回ごと・2 つのリスト（実行・レビュー）に分けた（v16）。tasks.round はいまの回で、直しで検討中へ戻すたびに増える（新しい回は空から始まり、前の回のステップは残す）。回はステップがなくても進むので、ステップの最大からは読まずに持つ。いまあるステップは 1 回目の実行のリストに入れる */
export const TASKS_SCHEMA_V16 = `
ALTER TABLE tasks ADD COLUMN round INTEGER NOT NULL DEFAULT 1 CHECK (round >= 1);
ALTER TABLE task_steps ADD COLUMN round INTEGER NOT NULL DEFAULT 1 CHECK (round >= 1);
ALTER TABLE task_steps ADD COLUMN kind TEXT NOT NULL DEFAULT 'run';
`;

/**
 * レビューの回・指摘・経緯と修正後の再レビュー要否を足した（v21）。既存の task_events の reviewing → confirming から完了したレビューの回を引き継ぎ（指摘数と作業場所は NULL）、移行時点でレビュー中のタスクには進行中の回を 1 つ作る（完了回数は増やさない）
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

/** タスクの実装作業場所とプロジェクトごとのブランチ名接頭辞既定の表（v23）。種類とパスの組（task_reviews と同じ）は、2 本目の列を足すときに付ける（1 本目の列がもうあるので、列の CHECK から読める） */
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

/**
 * ステップをリスト（実装 N・直し N）に分け、完了条件を行の印にした（v25）。いまある実行のステップは、回の順に「実装 N」へ移す
 * （ステップのない回は飛ばして番号を詰める）。いまの回のリストは、仕様作成なら確定前（下書き）、ほかは tasks.steps_confirmed_at の確定のまま。
 * 前の回のリストは確定済みにする（確定は記録だけで書き換えを止めないので、時刻は、その回のいちばん早いチェック、なければタスクを作った時刻）。
 * いまのリストは最後に使い始めたもの（used_at）で、移したリストは作った時刻と同じにする（同じ時刻なら後に作ったものなので、いまの回のリスト）。
 * 完了条件はいままで最後の行だったので、いちばん下の行に印を付ける。レビューの観点（kind = 'review'）はリストを持たず、回のまま残す
 */
export const TASKS_SCHEMA_V25 = `
CREATE TABLE task_step_lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  number INTEGER NOT NULL CHECK (number >= 1),
  finding_count INTEGER CHECK (finding_count >= 0),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  used_at TEXT NOT NULL,
  confirmed_at TEXT,
  UNIQUE (task_id, kind, number)
) STRICT;
ALTER TABLE task_steps ADD COLUMN list_id INTEGER REFERENCES task_step_lists(id) ON DELETE CASCADE;
INSERT INTO task_step_lists (task_id, kind, number, created_at, used_at, confirmed_at)
SELECT r.task_id, 'impl', ROW_NUMBER() OVER (PARTITION BY r.task_id ORDER BY r.round), t.created_at, t.created_at,
  CASE WHEN r.round < t.round THEN COALESCE(r.first_checked_at, t.created_at) WHEN t.state = 'spec_writing' THEN NULL ELSE t.steps_confirmed_at END
FROM (SELECT task_id, round, MIN(checked_at) AS first_checked_at FROM task_steps WHERE kind = 'run' GROUP BY task_id, round) r
JOIN tasks t ON t.id = r.task_id
ORDER BY r.task_id, r.round;
UPDATE task_steps SET list_id = (
  SELECT l.id FROM task_step_lists l WHERE l.task_id = task_steps.task_id AND l.kind = 'impl' AND l.number =
    (SELECT COUNT(DISTINCT p.round) FROM task_steps p WHERE p.task_id = task_steps.task_id AND p.kind = 'run' AND p.round <= task_steps.round)
) WHERE kind = 'run';
ALTER TABLE task_steps ADD COLUMN is_goal INTEGER NOT NULL DEFAULT 0 CHECK (is_goal IN (0, 1)) CHECK (is_goal = 0 OR list_id IS NOT NULL);
UPDATE task_steps SET is_goal = 1
WHERE list_id IS NOT NULL AND id = (SELECT b.id FROM task_steps b WHERE b.list_id = task_steps.list_id ORDER BY b.position DESC, b.id DESC LIMIT 1);
CREATE INDEX idx_task_steps_list ON task_steps(list_id);
CREATE UNIQUE INDEX idx_task_steps_goal ON task_steps(list_id) WHERE is_goal = 1;
ALTER TABLE tasks DROP COLUMN steps_confirmed_at;
`;

/**
 * レビューの記録を側（spec = 仕様レビュー・impl = 実装後レビュー）ごとに分け、観点をレビューの中に置いて、回（round）をなくした（v26）。
 * - いまの記録はすべて実装後レビューで、番号はそのまま（AI がまとめた「レビュー N.md」の番号と合わせるため）。進行中のまま実装後レビュー中を出た記録は中断中にする
 *   （見ていたものの記録 snapshot がないので、次に始めるときは比べられず、新しい回になる）。進行中と中断中は側ごとに 1 つまで（索引で守る）
 * - 回ごとのレビューの観点は、その回の最後の実装後レビューの観点（部分はコード）にする（再レビューのたびに書き直していたので、残っているのは最後のレビューの観点だけ）。
 *   その回に記録がなければ記録を足す（いまの回で実装後レビュー中なら進行中、ほかは完了で指摘 0 件。番号はいまの最大の続き）
 * - task_reviews は UNIQUE を側ごとに変えるため、task_steps は list_id を必須にするため作り直す。表を消すと指摘と経緯の回の ID が外れる
 *   （ON DELETE SET NULL。移行のトランザクションの中では外部キーを止められない）ので、一時の表に写して戻す
 */
export const TASKS_SCHEMA_V26 = `
INSERT INTO task_reviews (task_id, review_number, impl_round, status, finding_count, started_at, completed_at)
SELECT task_id, base + ROW_NUMBER() OVER (PARTITION BY task_id ORDER BY round), round,
  CASE WHEN active THEN 'in_progress' ELSE 'completed' END,
  CASE WHEN active THEN NULL ELSE 0 END,
  CASE WHEN active THEN state_changed_at ELSE COALESCE(first_checked_at, created_at) END,
  CASE WHEN active THEN NULL ELSE COALESCE(last_checked_at, created_at) END
FROM (
  SELECT g.task_id, g.round, g.first_checked_at, g.last_checked_at, t.created_at, t.state_changed_at,
    COALESCE((SELECT MAX(r.review_number) FROM task_reviews r WHERE r.task_id = g.task_id), 0) AS base,
    (t.state = 'impl_reviewing' AND g.round = t.round AND NOT EXISTS (SELECT 1 FROM task_reviews r WHERE r.task_id = g.task_id AND r.status = 'in_progress')) AS active
  FROM (SELECT task_id, round, MIN(checked_at) AS first_checked_at, MAX(checked_at) AS last_checked_at FROM task_steps WHERE kind = 'review' AND list_id IS NULL GROUP BY task_id, round) g
  JOIN tasks t ON t.id = g.task_id
  WHERE NOT EXISTS (SELECT 1 FROM task_reviews r WHERE r.task_id = g.task_id AND r.impl_round = g.round)
)
ORDER BY task_id, round;
CREATE TEMP TABLE v26_viewpoints AS
SELECT s.id AS step_id, s.task_id, s.text, s.position, s.checked_at, s.checked_by,
  (SELECT r.id FROM task_reviews r WHERE r.task_id = s.task_id AND r.impl_round = s.round ORDER BY r.review_number DESC, r.id DESC LIMIT 1) AS review_id
FROM task_steps s WHERE s.kind = 'review' AND s.list_id IS NULL;
CREATE TEMP TABLE v26_finding_reviews AS SELECT id, first_review_id FROM task_review_findings WHERE first_review_id IS NOT NULL;
CREATE TEMP TABLE v26_entry_reviews AS SELECT id, review_id FROM task_review_finding_entries WHERE review_id IS NOT NULL;
CREATE TABLE task_reviews_v26 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  side TEXT NOT NULL,
  review_number INTEGER NOT NULL CHECK (review_number >= 1),
  status TEXT NOT NULL,
  workplace_kind TEXT,
  worktree_path TEXT CHECK (worktree_path <> ''),
  snapshot TEXT CHECK (snapshot <> ''),
  finding_count INTEGER CHECK (finding_count >= 0),
  started_at TEXT NOT NULL DEFAULT (${NOW}),
  completed_at TEXT,
  UNIQUE (task_id, side, review_number),
  CHECK (workplace_kind IS NOT 'worktree' OR worktree_path IS NOT NULL),
  CHECK (workplace_kind IS 'worktree' OR worktree_path IS NULL)
) STRICT;
INSERT INTO task_reviews_v26 (id, task_id, side, review_number, status, workplace_kind, worktree_path, finding_count, started_at, completed_at)
SELECT r.id, r.task_id, 'impl', r.review_number,
  CASE WHEN r.status = 'in_progress' AND t.state <> 'impl_reviewing' THEN 'interrupted' ELSE r.status END,
  r.workplace_kind, r.worktree_path, r.finding_count, r.started_at, r.completed_at
FROM task_reviews r JOIN tasks t ON t.id = r.task_id;
DROP TABLE task_reviews;
ALTER TABLE task_reviews_v26 RENAME TO task_reviews;
UPDATE task_review_findings SET first_review_id = (SELECT v.first_review_id FROM temp.v26_finding_reviews v WHERE v.id = task_review_findings.id)
WHERE id IN (SELECT id FROM temp.v26_finding_reviews);
UPDATE task_review_finding_entries SET review_id = (SELECT v.review_id FROM temp.v26_entry_reviews v WHERE v.id = task_review_finding_entries.id)
WHERE id IN (SELECT id FROM temp.v26_entry_reviews);
CREATE UNIQUE INDEX idx_task_reviews_open ON task_reviews(task_id, side) WHERE status IN ('in_progress', 'interrupted');
CREATE TABLE task_review_viewpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  review_id INTEGER NOT NULL REFERENCES task_reviews(id) ON DELETE CASCADE,
  part TEXT,
  text TEXT NOT NULL CHECK (text <> ''),
  position INTEGER NOT NULL,
  checked_at TEXT,
  checked_by TEXT,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  CHECK ((checked_at IS NULL) = (checked_by IS NULL))
) STRICT;
CREATE INDEX idx_task_review_viewpoints_review ON task_review_viewpoints(review_id, position);
INSERT INTO task_review_viewpoints (task_id, review_id, part, text, position, checked_at, checked_by, created_at)
SELECT v.task_id, v.review_id, 'code', v.text, ROW_NUMBER() OVER (PARTITION BY v.review_id ORDER BY v.position, v.step_id) - 1, v.checked_at, v.checked_by, r.started_at
FROM temp.v26_viewpoints v JOIN task_reviews r ON r.id = v.review_id
ORDER BY v.review_id, v.position, v.step_id;
CREATE TABLE task_steps_v26 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  list_id INTEGER NOT NULL REFERENCES task_step_lists(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (text <> ''),
  position INTEGER NOT NULL,
  is_goal INTEGER NOT NULL DEFAULT 0 CHECK (is_goal IN (0, 1)),
  checked_at TEXT,
  checked_by TEXT,
  CHECK ((checked_at IS NULL) = (checked_by IS NULL))
) STRICT;
INSERT INTO task_steps_v26 (id, task_id, list_id, text, position, is_goal, checked_at, checked_by)
SELECT id, task_id, list_id, text, position, is_goal, checked_at, checked_by FROM task_steps WHERE list_id IS NOT NULL;
DROP TABLE task_steps;
ALTER TABLE task_steps_v26 RENAME TO task_steps;
CREATE INDEX idx_task_steps_task ON task_steps(task_id, position);
CREATE INDEX idx_task_steps_list ON task_steps(list_id);
CREATE UNIQUE INDEX idx_task_steps_goal ON task_steps(list_id) WHERE is_goal = 1;
ALTER TABLE tasks DROP COLUMN round;
DROP TABLE temp.v26_viewpoints;
DROP TABLE temp.v26_finding_reviews;
DROP TABLE temp.v26_entry_reviews;
`;

/**
 * レビュー指摘に側・部分・チップ・問いと選択肢・答えを足し、修正の記録の表を作った（v27）。
 * - 側はレビューに付いた指摘ならそのレビューの側、どのレビューにも属さない指摘は実装側（実装のレビューしかなかったため）。部分は実装側ならコード
 * - チップはどれも「AI に任せてよい」（問いも選択肢もないので「人の判断が要る」にはしない。☑ は足さず、直すものは人が選ぶ。いまの選び方と同じにするため）
 * - ☑（selected_for_fix）は未対応の指摘にだけ残す（直し終えたら外れる決まりにしたので、表の CHECK で守る）。外す前に、修正の状態にいるタスクの
 *   修正の記録を作り、そのとき付いていた直す範囲の指摘を対象に入れる（修正済みの指摘の ☑ を外しても、いまの修正の進みが変わらないように）
 * - 答えは種類（answer_kind。値の一覧は CHECK にしない）と、選んだ選択肢の番号か「そのほか」の文、答えた所と時刻。答えていなければどれも NULL
 */
export const TASKS_SCHEMA_V27 = `
ALTER TABLE task_review_findings ADD COLUMN side TEXT NOT NULL DEFAULT 'impl';
UPDATE task_review_findings SET side = COALESCE((SELECT r.side FROM task_reviews r WHERE r.id = task_review_findings.first_review_id), 'impl');
ALTER TABLE task_review_findings ADD COLUMN part TEXT CHECK (part IS NULL OR side = 'impl');
UPDATE task_review_findings SET part = 'code' WHERE side = 'impl';
CREATE TABLE task_fix_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  side TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_task_fix_records_task ON task_fix_records(task_id, side, id);
CREATE TABLE task_fix_record_findings (
  record_id INTEGER NOT NULL REFERENCES task_fix_records(id) ON DELETE CASCADE,
  finding_id INTEGER NOT NULL REFERENCES task_review_findings(id) ON DELETE CASCADE,
  PRIMARY KEY (record_id, finding_id)
) STRICT;
CREATE INDEX idx_task_fix_record_findings_finding ON task_fix_record_findings(finding_id);
INSERT INTO task_fix_records (task_id, side)
SELECT id, CASE WHEN state = 'spec_review_fixing' THEN 'spec' ELSE 'impl' END FROM tasks
WHERE state IN ('spec_review_fixing', 'impl_review_fix_step_writing', 'impl_review_fixing') ORDER BY id;
INSERT INTO task_fix_record_findings (record_id, finding_id)
SELECT r.id, f.id FROM task_fix_records r JOIN task_review_findings f ON f.task_id = r.task_id
WHERE f.selected_for_fix = 1 AND (r.side = 'impl' OR f.side = 'spec');
UPDATE task_review_findings SET selected_for_fix = 0 WHERE status <> 'open';
ALTER TABLE task_review_findings ADD COLUMN needs_human INTEGER NOT NULL DEFAULT 0 CHECK (needs_human IN (0, 1)) CHECK (selected_for_fix = 0 OR status = 'open');
ALTER TABLE task_review_findings ADD COLUMN question TEXT CHECK (question <> '');
ALTER TABLE task_review_findings ADD COLUMN options TEXT CHECK (options IS NULL OR (json_valid(options) AND json_type(options) = 'array'));
ALTER TABLE task_review_findings ADD COLUMN skip_reason TEXT CHECK (skip_reason <> '');
ALTER TABLE task_review_findings ADD COLUMN answer_kind TEXT;
ALTER TABLE task_review_findings ADD COLUMN answer_option INTEGER CHECK (answer_option >= 0) CHECK ((answer_option IS NOT NULL) = (answer_kind IS 'option'));
ALTER TABLE task_review_findings ADD COLUMN answer_text TEXT CHECK (answer_text <> '') CHECK ((answer_text IS NOT NULL) = (answer_kind IS 'other'));
ALTER TABLE task_review_findings ADD COLUMN answer_via TEXT CHECK ((answer_via IS NULL) = (answer_kind IS NULL));
ALTER TABLE task_review_findings ADD COLUMN answered_at TEXT CHECK ((answered_at IS NULL) = (answer_kind IS NULL));
`;

/** v28: 頼み方の種類から「調べる」（research）をなくしたので、保存していた文を消す（ほかの種類の文はそのまま。読むときも知らない種類は読まない） */
export const TASKS_SCHEMA_V28 = "DELETE FROM task_prompts WHERE kind = 'research';";

/** v29: 作業を頼まれたチャットとそのチャットになった時刻（いまのタスクは null）。チャットを本当に消したら空にする（時刻は残っても読まない） */
export const TASKS_SCHEMA_V29 = `
ALTER TABLE tasks ADD COLUMN worker_chat_id INTEGER REFERENCES chats(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN worker_chat_at TEXT CHECK (worker_chat_at IS NOT NULL OR worker_chat_id IS NULL);
CREATE INDEX idx_tasks_worker_chat ON tasks(worker_chat_id);
`;

/** v30: 頼むボタンの依頼の番号。最後に出した番号（戻さない。いまのタスクは 0）と、いまの依頼の番号（ない = null）。送信待ちの印と照らし合わせるだけなので控えに入れない */
export const TASKS_SCHEMA_V30 = `
ALTER TABLE tasks ADD COLUMN last_request_number INTEGER NOT NULL DEFAULT 0 CHECK (last_request_number >= 0);
ALTER TABLE tasks ADD COLUMN request_number INTEGER CHECK (request_number >= 1 AND request_number <= last_request_number);
`;

/** v32: 一続きの作業（chat の WorkChain の ID）ごとの、AI がこのタスクの青の状態へ移した・作業の書き込みをした印（止まった作業を取り消すかを決める）。タスクを消したら消え、控えには入れない */
export const TASKS_SCHEMA_V32 = "CREATE TABLE task_work_chains (task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, chain_id TEXT NOT NULL CHECK (chain_id <> ''), PRIMARY KEY (task_id, chain_id)) STRICT;";

/** v34: 状態の確かめ（実装待ち・完了・取消・取消から戻す）とステップを変える確かめをなくしたので、まだ押されていないものを「済んでいます」にする（AI は状態を聞かずに移し、チェックのないステップは聞かずに直す。前に出したものは読むだけで押せない。flow.ts の proposalApplies） */
export const TASKS_SCHEMA_V34 = `UPDATE task_proposals SET status = 'stale', resolved_at = ${NOW} WHERE status = 'pending' AND kind IN ('confirm_steps', 'edit_steps', 'done', 'cancel', 'restore');`;
