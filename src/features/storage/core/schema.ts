/**
 * ストレージ（v56）。storage_results = 登録（id = StorageSource の id）ごとの、前に測った結果（大きさだけ。名前や消せない理由は古いと困るので持たない。測れたことがなければ result と measured_at は NULL）。
 * storage_job = まとめて消している途中の覚え（job）と、終わったあとの知らせ（notice）。1 行だけ。どちらもなくなっても測り直せば戻る
 */
export const STORAGE_SCHEMA_V56 = `
CREATE TABLE storage_results (
  id TEXT PRIMARY KEY CHECK (id <> ''),
  measured_at TEXT CHECK (measured_at <> ''),
  result TEXT CHECK (json_valid(result) AND json_type(result) = 'object'),
  failed INTEGER NOT NULL DEFAULT 0 CHECK (failed IN (0, 1))
) STRICT;
CREATE TABLE storage_job (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  job TEXT CHECK (json_valid(job) AND json_type(job) = 'object'),
  notice TEXT CHECK (json_valid(notice) AND json_type(notice) = 'object')
) STRICT;
INSERT INTO storage_job (id) VALUES (1);
`;
