/**
 * ai の表（v1）。project_ai_defaults はプロジェクトの AI ごとのチャットの既定（options は ChatDefaultsPatch = 書いた項目だけ。書いていない項目はアプリの設定のその AI の既定）。
 * provider は AI の ID（値の一覧なので CHECK にしない）
 */
export const AI_SCHEMA_V1 = `
CREATE TABLE project_ai_defaults (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider <> ''),
  options TEXT NOT NULL CHECK (json_valid(options) AND json_type(options) = 'object'),
  PRIMARY KEY (project_id, provider)
) STRICT;
`;

/**
 * v41: 消すのを待っている AI の会話。Kickoff が裏で開いた一時の会話と、消した会話のサブエージェントの残り物（parent_id はその消した会話。一時の会話は NULL）。
 * leftover_only は、会話ではなく残り物だけを消すもの。tried_at は最後に消そうとした時刻（NULL = まだ）
 */
export const AI_SCHEMA_V41 = `
CREATE TABLE session_disposals (
  provider TEXT NOT NULL CHECK (provider <> ''),
  session_id TEXT NOT NULL CHECK (session_id <> ''),
  parent_id TEXT CHECK (parent_id <> ''),
  leftover_only INTEGER NOT NULL CHECK (leftover_only IN (0, 1)),
  created_at TEXT NOT NULL,
  tried_at TEXT,
  PRIMARY KEY (provider, session_id)
) STRICT;
`;
