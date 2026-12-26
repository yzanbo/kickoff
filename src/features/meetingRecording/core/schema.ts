import { NOW } from "@/foundation/core/db/db";

/**
 * 会議の録音（v17）。録音の中身（区切りのファイル・録音のコマンドとのやり取り）はデータのフォルダに置き、ここは録音ごとの管理の情報だけを持つ。
 * - meeting_recordings: 録音 1 回（始めてから止めるまで。「続きを録る」は同じノートの新しい行）。project_id が NULL の行は共通のノート。
 *   note_path は置き場所（place）のノートのフォルダからの相対パス。audio_files は音声のファイル（[{ "name", "duration_ms", "offset_ms" }]。offset_ms は続きの頭のノート全体の経過）。
 *   speakers は話者の情報（どの時間がどの話者か・名前の対応・声の見本の時刻。まだ分けていなければ NULL）。stop_reason が NULL なのは、録音中か利用者が止めたとき
 * - meeting_recording_note_ops: ノートへの後からの書き込み（話者の差し込み・遅れて届いた文字など）。繰り返しても同じになる操作を、当てる順（id）に残す。
 *   fingerprint は当てたあとのファイルの指紋（開いている編集が、外の変更の知らせを自分の当てた操作と見分ける）
 * 状態・置き場所・止まった理由の値の一覧は CHECK にしない（増やすと表を作り直すため）
 */
export const MEETING_RECORDING_SCHEMA_V17 = `
CREATE TABLE meeting_recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  place TEXT NOT NULL,
  note_path TEXT NOT NULL CHECK (note_path <> ''),
  state TEXT NOT NULL,
  method TEXT NOT NULL,
  language TEXT NOT NULL,
  model TEXT NOT NULL CHECK (model <> ''),
  source TEXT NOT NULL CHECK (json_valid(source) AND json_type(source) = 'object'),
  audio_files TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(audio_files) AND json_type(audio_files) = 'array'),
  speakers TEXT CHECK (speakers IS NULL OR (json_valid(speakers) AND json_type(speakers) = 'object')),
  stop_reason TEXT CHECK (stop_reason <> ''),
  started_at TEXT NOT NULL DEFAULT (${NOW}),
  ended_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_meeting_recordings_note ON meeting_recordings(project_id, place, note_path);
CREATE TABLE meeting_recording_note_ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recording_id INTEGER NOT NULL REFERENCES meeting_recordings(id) ON DELETE CASCADE,
  op TEXT NOT NULL CHECK (json_valid(op) AND json_type(op) = 'object'),
  fingerprint TEXT NOT NULL CHECK (fingerprint <> ''),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_meeting_recording_note_ops_recording ON meeting_recording_note_ops(recording_id, id);
`;

/**
 * 会議の録音（v18）。recorder_id は録音のコマンドの区切りの置き場の名前（会議の録音のフォルダの中）、
 * error は話者を付けられなかった・起こせなかったときの理由（なければ NULL）
 */
export const MEETING_RECORDING_SCHEMA_V18 = `
ALTER TABLE meeting_recordings ADD COLUMN recorder_id TEXT CHECK (recorder_id <> '');
ALTER TABLE meeting_recordings ADD COLUMN error TEXT CHECK (error <> '');
`;

/**
 * 会議の録音（v43）。result_seen は、済んだこと（話者を付けた・付けられなかった・途中で止まった）を知らせる上の行を、利用者が見終えたか。
 * 前からある録音は見終えたことにし、ノートを開くたびに昔の録音を知らせない
 */
export const MEETING_RECORDING_SCHEMA_V43 = `
ALTER TABLE meeting_recordings ADD COLUMN result_seen INTEGER NOT NULL DEFAULT 0 CHECK (result_seen IN (0, 1));
UPDATE meeting_recordings SET result_seen = 1;
`;

/**
 * 会議の録音（v55）。trashed は、ノートを Kickoff でゴミ箱に入れたか（期限が過ぎて本当に消えたあとも残す: 消したと分かっている録音で、
 * 「録音のフォルダが見つかりません」と知らせないため）
 */
export const MEETING_RECORDING_SCHEMA_V55 = `
ALTER TABLE meeting_recordings ADD COLUMN trashed INTEGER NOT NULL DEFAULT 0 CHECK (trashed IN (0, 1));
`;
