import type { TrashDetails, TrashKind } from "@shared/trash/types";
import { col, table } from "@/foundation/core/db/table";

/**
 * Kickoff のゴミ箱（v1）。中身のファイルは保存先の trash/<id>/ に置き、ここには元の場所・だれが消したかなどを持つ。id は置き場のフォルダ名（uuid）。
 * kind（file / chat / project / session / worktree）は CHECK にしない。chat_id はゴミ箱に入れたチャット、by_chat_id は消したチャット（どちらも FK なし。
 * 名前はチャットの機能が登録した関数で引く）。trashed_at は片付けと同じ時計で入れる側が付ける（既定を持たない）
 */
export const TRASH_SCHEMA_V1 = `
CREATE TABLE trash_items (
  id TEXT PRIMARY KEY CHECK (id <> ''),
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind <> ''),
  label TEXT NOT NULL CHECK (label <> ''),
  origin TEXT CHECK (origin <> ''),
  is_dir INTEGER NOT NULL DEFAULT 0 CHECK (is_dir IN (0, 1)),
  size INTEGER CHECK (size IS NULL OR size >= 0),
  chat_id INTEGER,
  by_chat_id INTEGER,
  details TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details) AND json_type(details) = 'object'),
  trashed_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_trash_items_project ON trash_items(project_id, trashed_at);
CREATE INDEX idx_trash_items_trashed ON trash_items(trashed_at);
`;

/**
 * v39: 完全に消し始めた時刻。中身を少しずつ消すので、途中で落ちると半分だけ残る。印のある行は戻せず、一覧にも出さず、次の片付けで続きから消す
 */
export const TRASH_SCHEMA_V39 = `
ALTER TABLE trash_items ADD COLUMN purge_started_at TEXT CHECK (purge_started_at <> '');
`;

/** trash_items の表の列 */
export const trashItemsTable = table(
  "trash_items",
  {
    id: col.text(),
    project_id: col.int().nullable(),
    kind: col.text<TrashKind>(),
    label: col.text(),
    origin: col.text().nullable(),
    is_dir: col.bool(),
    size: col.int().nullable(),
    chat_id: col.int().nullable(),
    by_chat_id: col.int().nullable(),
    details: col.json<TrashDetails>(),
    trashed_at: col.time(),
    purge_started_at: col.time().nullable(),
  },
  { order: "trashed_at DESC, id" },
);
