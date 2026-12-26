/**
 * 消えた守るフォルダの覚え（v55）。path は置き場（area）のフォルダからの相対で、lost は消えたと分かったときに見つからなかったもの（同じく相対。JSON の配列）。
 * dismissed は、知らせを × で閉じたか（起動し直しても出し直さないため、メモリではなく表に置く）
 */
export const NOTES_SCHEMA_V55 = `
CREATE TABLE note_missing_folders (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  area TEXT NOT NULL CHECK (area <> ''),
  path TEXT NOT NULL CHECK (path <> ''),
  lost TEXT NOT NULL CHECK (json_valid(lost) AND json_type(lost) = 'array'),
  dismissed INTEGER NOT NULL DEFAULT 0 CHECK (dismissed IN (0, 1)),
  PRIMARY KEY (project_id, area, path)
) STRICT;
`;
