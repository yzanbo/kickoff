import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";
import type { TrustState } from "@shared/projectTrust/types";

/**
 * プロジェクトの信頼（v11）。行のないプロジェクトは未確認（登録済みのプロジェクトも未確認から始めるので、入れ替えで書き換えるデータはない）。
 * project_trust_mcps は覚えた MCP の答え（設定ファイルと名前ごと。信頼したときにあった MCP は use）。プロジェクトを消すと一緒に消える
 */
export const PROJECT_TRUST_SCHEMA_V11 = `
CREATE TABLE project_trust (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  trust TEXT NOT NULL,
  decided_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE TABLE project_trust_mcps (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file TEXT NOT NULL CHECK (file <> ''),
  name TEXT NOT NULL CHECK (name <> ''),
  answer TEXT NOT NULL,
  decided_at TEXT NOT NULL DEFAULT (${NOW}),
  PRIMARY KEY (project_id, file, name)
) STRICT;
`;

/** project_trust の表の列（変えるたびに decided_at を進める） */
export const projectTrustTable = table("project_trust", { project_id: col.int(), trust: col.text<TrustState>(), decided_at: col.time() }, { key: "project_id", touch: "decided_at" });
