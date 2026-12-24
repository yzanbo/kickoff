import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";
import type { WorktreeCleanupStep } from "@shared/worktrees/cleanup";
import type { WorktreeComposeName, WorktreePortSlot } from "@shared/worktrees/envTypes";

/**
 * ワークツリー（v1）。作業するフォルダ（GitWorktree の path）ごとに 1 行で、色と実行環境を持つ。
 * hue は初めて見たときに決めた色相（ブランチを替えても・ワークツリーを消しても変えず、同じフォルダに作り直したときも同じ色。プロジェクトを消せば消える）。
 * env_ の列は実行環境（ポートの範囲・範囲の中の番号の対応・Kickoff が割り当てた組の名前・知らせ。範囲は全プロジェクトで 1 つのワークツリーにだけ渡す）で、
 * env_created_at が NULL なら実行環境なし（実行環境を消す = env_ の列を NULL と '[]' に戻す）
 */
export const WORKTREES_SCHEMA_V1 = `
CREATE TABLE worktrees (
  path TEXT PRIMARY KEY CHECK (path <> ''),
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  hue INTEGER CHECK (hue IS NULL OR hue BETWEEN 0 AND 359),
  env_band INTEGER UNIQUE CHECK (env_band IS NULL OR env_band > 0),
  env_host TEXT CHECK (env_host <> ''),
  env_slots TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(env_slots) AND json_type(env_slots) = 'array'),
  env_compose_names TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(env_compose_names) AND json_type(env_compose_names) = 'array'),
  env_rewritten TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(env_rewritten) AND json_type(env_rewritten) = 'array'),
  env_issues TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(env_issues) AND json_type(env_issues) = 'array'),
  env_blocked TEXT CHECK (env_blocked <> ''),
  env_created_at TEXT,
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_worktrees_project ON worktrees(project_id);
`;

/**
 * v12: ポートの範囲の先頭の列の名前を API の形（WorktreeEnv の range_start）にそろえる。
 * RENAME COLUMN は UNIQUE・CHECK の中の列名も書き換え、渡してある範囲はそのまま残る（作り直すと使用中の範囲が空いて重なるため）
 */
export const WORKTREES_SCHEMA_V12 = "ALTER TABLE worktrees RENAME COLUMN env_band TO env_range_start;";

/** ワークツリー（作業するフォルダごとに 1 行。色 hue と実行環境 env_。実行環境があるのは env_created_at のある行） */
export const worktreesTable = table(
  "worktrees",
  {
    path: col.text(),
    project_id: col.int(),
    hue: col.int().nullable(),
    env_range_start: col.int().nullable(),
    env_host: col.text().nullable(),
    env_slots: col.json<WorktreePortSlot[]>(),
    env_compose_names: col.json<WorktreeComposeName[]>(),
    env_rewritten: col.json<string[]>(),
    env_issues: col.json<string[]>(),
    env_blocked: col.text().nullable(),
    env_created_at: col.time().nullable(),
    created_at: col.time(),
  },
  { key: "path" },
);

/**
 * できなかった後片付け（v6）。終了の上限で打ち切った後片付けの、済ませられなかった手順（steps）を残し、次の起動で画面が知らせる（知らせ終えたら消す）。
 * id は後片付けの ID。外付けから Mac 内のゴミ箱へ写す手順は入れない（次の起動で続きを写す）
 */
export const WORKTREES_SCHEMA_V6 = `
CREATE TABLE worktree_cleanup_leftovers (
  id TEXT PRIMARY KEY CHECK (id <> ''),
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL CHECK (path <> ''),
  branch TEXT CHECK (branch <> ''),
  steps TEXT NOT NULL CHECK (json_valid(steps) AND json_type(steps) = 'array'),
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
CREATE INDEX idx_worktree_cleanup_leftovers_project ON worktree_cleanup_leftovers(project_id);
`;

/**
 * v45: GitHub 側のブランチだけを消す後片付け（フォルダがない）も残せるように、path を NULL にできる形へ作り直して写す（列の NOT NULL はあとから外せない）。
 * フォルダもブランチもない行は、何の後片付けか分からないので断る
 */
export const WORKTREES_SCHEMA_V45 = `
CREATE TABLE worktree_cleanup_leftovers_v44 (
  id TEXT PRIMARY KEY CHECK (id <> ''),
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT CHECK (path <> ''),
  branch TEXT CHECK (branch <> ''),
  steps TEXT NOT NULL CHECK (json_valid(steps) AND json_type(steps) = 'array'),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  CHECK (path IS NOT NULL OR branch IS NOT NULL)
) STRICT;
INSERT INTO worktree_cleanup_leftovers_v44 (id, project_id, path, branch, steps, created_at)
  SELECT id, project_id, path, branch, steps, created_at FROM worktree_cleanup_leftovers;
DROP TABLE worktree_cleanup_leftovers;
ALTER TABLE worktree_cleanup_leftovers_v44 RENAME TO worktree_cleanup_leftovers;
CREATE INDEX idx_worktree_cleanup_leftovers_project ON worktree_cleanup_leftovers(project_id);
`;

/** できなかった後片付け（後片付けごとに 1 行） */
export const worktreeCleanupLeftoversTable = table("worktree_cleanup_leftovers", {
  id: col.text(),
  project_id: col.int(),
  path: col.text().nullable(),
  branch: col.text().nullable(),
  steps: col.json<WorktreeCleanupStep[]>(),
  created_at: col.time(),
}, { order: "created_at, id" });

/**
 * v51: 新しいブランチを何から作ったか。ブランチごとに 1 行で、元のブランチと、作ったときの元のコミットを覚える（マージ済みか・あと何件かは覚えず、そのつど Git で調べる）。
 * repo は本体とワークツリーで共通の .git のフォルダ（リポジトリの中の別々のフォルダを別のプロジェクトにできるので、プロジェクトごとには分けない）。
 * project_id は作ったプロジェクトで、プロジェクトを消したときに一緒に消すためだけに使う。
 * in_default は、作ったときに元がもう既定のブランチに含まれていたか（含まれていたなら、いま含まれていても「マージした」とは言えない）。
 * merged は、見つけたマージ済みの PR（いつもひとまとめに書き換える）。
 * worktrees の表に列を足さないのは、あちらは実行環境を消すと色のない行が消えるため。ワークツリーを消しても、この行は残す（ゴミ箱から戻したときに使う）
 */
export const WORKTREES_SCHEMA_V51 = `
CREATE TABLE worktree_bases (
  repo TEXT NOT NULL CHECK (repo <> ''),
  branch TEXT NOT NULL CHECK (branch <> ''),
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  base_ref TEXT NOT NULL CHECK (base_ref LIKE 'refs/%'),
  base_sha TEXT NOT NULL CHECK (base_sha <> ''),
  in_default INTEGER NOT NULL CHECK (in_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (${NOW}),
  merged TEXT CHECK (merged IS NULL OR (json_valid(merged) AND json_type(merged) = 'object')),
  PRIMARY KEY (repo, branch)
) STRICT;
CREATE INDEX idx_worktree_bases_project ON worktree_bases(project_id);
`;

/** マージ済みの PR */
export interface MergedPull {
  number: number;
  /** 送り先のブランチの名前 */
  into: string;
  /** PR の最後のコミット */
  head_sha: string;
  /** 送り先にできたマージのコミット（スカッシュ・リベースなら、その最後のコミット。分からなければ null） */
  merge_commit: string | null;
  merged_at: string;
}

/** 覚えた PR（tips = この PR に入っていると確かめた、元のブランチの先。PR のコミットが手元から消えても見分けられる） */
export interface MergedBase extends MergedPull {
  tips: string[];
}

/** 新しいブランチの元（リポジトリとブランチの組ごとに 1 行。行は rowid で引く） */
export const worktreeBasesTable = table(
  "worktree_bases",
  {
    repo: col.text(),
    branch: col.text(),
    project_id: col.int(),
    base_ref: col.text(),
    base_sha: col.text(),
    in_default: col.bool(),
    merged: col.json<MergedBase>().nullable(),
    created_at: col.time(),
  },
  { key: "rowid" },
);
