import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";

/**
 * 定型文（v1）。一覧は 1 つで、project_id が NULL ならすべてのプロジェクト（共通のチャットも）、番号ならそのプロジェクトだけ（プロジェクトを消すと一緒に消える）。
 * position はすべての定型文で 1 つの並び（0 始まり）。範囲は v5 で snippet_scopes に移した
 */
export const SNIPPETS_SCHEMA_V1 = `
CREATE TABLE snippets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT CHECK (label <> ''),
  text TEXT NOT NULL CHECK (text <> ''),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  updated_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_snippets_position ON snippets(position);
`;

/**
 * v5: 範囲をいくつものプロジェクト・タグにする。all_projects はすべてのプロジェクト（範囲の行は持たない）。
 * そうでなければ snippet_scopes の行（1 行に、プロジェクトかタグのどちらか 1 つ）のどれかに当たるプロジェクトで使う。
 * プロジェクトを消すと、そのプロジェクトの行だけが消え、定型文は残る（行が 0 件になれば「使うプロジェクトなし」）。
 * 「すべて」を行の 0 件で表さないのは、選んだプロジェクトが全部消えた定型文が「すべて」に化けないため。
 * project_id は外部キーを持つ列なので DROP COLUMN できず、表を作り直す（ほかの表から snippets を指す外部キーはない）。
 * いまの project_id は、NULL なら all_projects = 1、番号なら範囲の行 1 つに写す
 */
export const SNIPPETS_SCHEMA_V5 = `
ALTER TABLE snippets RENAME TO snippets_v1;
DROP INDEX idx_snippets_position;
CREATE TABLE snippets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  all_projects INTEGER NOT NULL CHECK (all_projects IN (0, 1)),
  label TEXT CHECK (label <> ''),
  text TEXT NOT NULL CHECK (text <> ''),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  updated_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_snippets_position ON snippets(position);
INSERT INTO snippets (id, all_projects, label, text, position, created_at, updated_at)
  SELECT id, project_id IS NULL, label, text, position, created_at, updated_at FROM snippets_v1;
CREATE TABLE snippet_scopes (
  snippet_id INTEGER NOT NULL REFERENCES snippets(id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  tag TEXT CHECK (tag <> ''),
  CHECK ((project_id IS NULL) <> (tag IS NULL))
) STRICT;
CREATE UNIQUE INDEX idx_snippet_scopes_project ON snippet_scopes(snippet_id, project_id) WHERE project_id IS NOT NULL;
CREATE UNIQUE INDEX idx_snippet_scopes_tag ON snippet_scopes(snippet_id, tag) WHERE tag IS NOT NULL;
CREATE INDEX idx_snippet_scopes_project_id ON snippet_scopes(project_id);
INSERT INTO snippet_scopes (snippet_id, project_id) SELECT id, project_id FROM snippets_v1 WHERE project_id IS NOT NULL;
DROP TABLE snippets_v1;
`;

/** snippets の表の列（範囲の行は snippet_scopes。並びはすべての定型文で 1 つ・0 始まり。変えるたびに updated_at を進める） */
export const snippetsTable = table(
  "snippets",
  { id: col.int(), all_projects: col.bool(), label: col.text().nullable(), text: col.text(), position: col.int(), created_at: col.time(), updated_at: col.time() },
  { order: "position, id", position: { column: "position", base: 0 }, touch: "updated_at" },
);
