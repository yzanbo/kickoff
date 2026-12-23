import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";

/**
 * v47: プロジェクトのグループ。それまでのタグは、先頭のタグをグループにする（1 つのプロジェクトは 1 つのグループにだけ入る）。
 * ID は使い回さない（画面に残った開閉・絞り込みが、あとから作った別のグループに当たらないように）。
 * project_group_layout は 1 行だけの表: ungrouped_position は No Project Group の位置（project_groups.position と同じ番号の並び。NULL = いつも最後）、
 * tag_order_pending は画面が覚えていたタグの並び順をまだ受け取っていないか。設定の表に置かないのは、並びと同じトランザクションで書き、同じ知らせで届けるため
 */
export const PROJECT_GROUPS_SCHEMA_V47 = `
CREATE TABLE project_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (name <> ''),
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE UNIQUE INDEX idx_project_groups_name ON project_groups(name);
CREATE TABLE project_group_layout (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ungrouped_position INTEGER,
  tag_order_pending INTEGER NOT NULL DEFAULT 0 CHECK (tag_order_pending IN (0, 1))
) STRICT;
ALTER TABLE projects ADD COLUMN group_id INTEGER REFERENCES project_groups(id) ON DELETE SET NULL;
CREATE INDEX idx_projects_group ON projects(group_id);
INSERT INTO project_groups (name, position)
  SELECT tag, row_number() OVER (ORDER BY tag)
  FROM (SELECT DISTINCT json_extract(tags, '$[0]') AS tag FROM projects WHERE json_array_length(tags) > 0);
INSERT INTO project_group_layout (id, tag_order_pending) VALUES (1, EXISTS (SELECT 1 FROM project_groups));
UPDATE projects
  SET group_id = (SELECT g.id FROM project_groups g WHERE g.name = json_extract(projects.tags, '$[0]'))
  WHERE json_array_length(tags) > 0;
`;

/** project_groups の表の列（行の型は ProjectGroup。位置は No Project Group と同じ番号の並びなので、店が決める） */
export const projectGroupsTable = table("project_groups", { id: col.int(), name: col.text(), position: col.int(), created_at: col.time() }, { order: "position, id" });

/** project_group_layout の表の列（id = 1 の 1 行だけ） */
export const projectGroupLayoutTable = table("project_group_layout", { id: col.int(), ungrouped_position: col.int().nullable(), tag_order_pending: col.bool() });
