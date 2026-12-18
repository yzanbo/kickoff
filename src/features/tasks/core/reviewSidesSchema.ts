// タスクの機能の v26 の SQL（src/app/core/migrations.ts が並べる）。ほかの版の SQL は ./schema.ts（合わせると 500 行を超えるため、大きな移行を分ける）
import { NOW } from "@/foundation/core/db/db";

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
