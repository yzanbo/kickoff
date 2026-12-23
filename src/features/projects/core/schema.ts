import type { ProjectIconKind } from "@shared/projects/icon";
import type { ProjectKind } from "@shared/projects/kinds";
import type { ProjectReference } from "@shared/projects/types";
import type { ProviderId } from "@shared/settings/types";
import { NOW } from "@/foundation/core/db/db";
import { col, table } from "@/foundation/core/db/table";

/**
 * プロジェクト（v1）。position は 1 始まり。note_folder は親フォルダの下のノートのフォルダ名（初めてノートを使ったときに決める）、
 * note_dir はこのプロジェクトだけ別の場所にするときの絶対パス（どちらも仮の置き場所で、notes の表へ移す）。AI ごとのチャットの既定は ai の表 project_ai_defaults。
 * description は v19 で消した。圧縮前指示・圧縮後指示は設定の共通の指示のあとにつなぐ（オフでも文は残す）。
 * github_account・github_remote は null なら gh で有効なアカウント・自動の remote。trashed_at はゴミ箱に入れた時刻（店の中だけ）
 */
export const PROJECTS_SCHEMA_V1 = `
CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (name <> ''),
  description TEXT CHECK (description <> ''),
  repo_path TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  hue INTEGER NOT NULL CHECK (hue BETWEEN 0 AND 359),
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  reference_paths TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(reference_paths) AND json_type(reference_paths) = 'array'),
  note_folder TEXT CHECK (note_folder <> ''),
  note_dir TEXT CHECK (note_dir <> ''),
  pre_compact_prompt TEXT CHECK (pre_compact_prompt <> ''),
  pre_compact_enabled INTEGER NOT NULL DEFAULT 1 CHECK (pre_compact_enabled IN (0, 1)),
  post_compact_prompt TEXT CHECK (post_compact_prompt <> ''),
  post_compact_enabled INTEGER NOT NULL DEFAULT 1 CHECK (post_compact_enabled IN (0, 1)),
  github_account TEXT CHECK (github_account <> ''),
  github_remote TEXT CHECK (github_remote <> ''),
  pr_watch INTEGER NOT NULL DEFAULT 1 CHECK (pr_watch IN (0, 1)),
  ci_watch INTEGER NOT NULL DEFAULT 1 CHECK (ci_watch IN (0, 1)),
  position INTEGER NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  archived_at TEXT,
  trashed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (${NOW})
) STRICT;
`;

/**
 * v2: プロジェクトの種類（NULL ならふつうのプロジェクト、'common' は共通のノートの見えないプロジェクト）。
 * 値の一覧は @shared/projects/kinds の配列で、CHECK にしない（種類を増やすたびに表を作り直さないため）
 */
export const PROJECTS_SCHEMA_V2 = "ALTER TABLE projects ADD COLUMN kind TEXT CHECK (kind <> '');";

/**
 * v4: プロジェクトのアイコン。icon_kind は NULL なら名前の頭文字（値の一覧は @shared/projects/icon の配列で、CHECK にしない）。
 * icon_text は自分で決めた文字、icon_image_at は画像を保存した時刻（画像がなければ NULL）。種類を変えても文字・画像は残す（戻せば前のものが出る）。
 * 画像は一覧（知らせのたびに送る）を重くしないよう別の表 project_icons に置く: image は印に出す 128px の PNG、source は範囲を選び直すための
 * 長い辺 1024px までの元の画像（WebP）、crop は source の上の切り抜きの範囲（px の x・y・size）。プロジェクトを消せば一緒に消える
 */
export const PROJECTS_SCHEMA_V4 = `
ALTER TABLE projects ADD COLUMN icon_kind TEXT CHECK (icon_kind <> '');
ALTER TABLE projects ADD COLUMN icon_text TEXT CHECK (icon_text <> '');
ALTER TABLE projects ADD COLUMN icon_image_at TEXT;
CREATE TABLE project_icons (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  image BLOB NOT NULL,
  source BLOB NOT NULL,
  crop TEXT NOT NULL CHECK (json_valid(crop) AND json_type(crop) = 'object')
) STRICT;
`;

/** v19: 概要の列 description を消す（AI への指示は人が AGENTS.md に書く。画面の欄も消した） */
export const PROJECTS_SCHEMA_V19 = "ALTER TABLE projects DROP COLUMN description;";

/** v46: タグの列 tags を消す（v44 でグループに移した。定型文の範囲の移行 v45 も読むので、そのあとに消す） */
export const PROJECTS_SCHEMA_V46 = "ALTER TABLE projects DROP COLUMN tags;";

/** projects の表の列（行の型は Project。ゴミ箱に入れたもの = trashed_at がある行は既定で隠す。並びは 1 始まり） */
export const projectsTable = table(
  "projects",
  {
    id: col.int(),
    name: col.text(),
    repo_path: col.text(),
    provider: col.text<ProviderId>(),
    hue: col.int(),
    group_id: col.int().nullable(),
    reference_paths: col.json<ProjectReference[]>(),
    note_folder: col.text().nullable(),
    note_dir: col.text().nullable(),
    pre_compact_prompt: col.text().nullable(),
    pre_compact_enabled: col.bool(),
    post_compact_prompt: col.text().nullable(),
    post_compact_enabled: col.bool(),
    github_account: col.text().nullable(),
    github_remote: col.text().nullable(),
    pr_watch: col.bool(),
    ci_watch: col.bool(),
    kind: col.text<ProjectKind>().nullable(),
    icon_kind: col.text<ProjectIconKind>().nullable(),
    icon_text: col.text().nullable(),
    icon_image_at: col.time().nullable(),
    position: col.int(),
    pinned: col.bool(),
    archived_at: col.time().nullable(),
    trashed_at: col.time().nullable().hidden(),
    created_at: col.time(),
  },
  { hide: { column: "trashed_at" }, order: "position, id", position: { column: "position", base: 1 } },
);
