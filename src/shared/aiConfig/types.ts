// AI の設定ファイルの取り決めの型（コア・画面で共有。Node・DOM・パッケージに依らない）
import type { ProviderId } from "@shared/settings/types";

/** 効く範囲（並びは強い順: 管理者 > このプロジェクト > すべてのプロジェクト） */
export const AI_CONFIG_SCOPES = ["managed", "project", "user"] as const;
export type AiConfigScope = (typeof AI_CONFIG_SCOPES)[number];

/** 範囲の画面の呼び名（語彙の表と同じ） */
export const AI_CONFIG_SCOPE_LABELS: Record<AiConfigScope, string> = {
  managed: "管理者",
  project: "このプロジェクト",
  user: "すべてのプロジェクト",
};

/** いちばん上の欄（全 AI 向けの全体のファイル）の ID と呼び名 */
export const AI_CONFIG_SECTION_ALL = "all" as const;
export type AiConfigSectionId = typeof AI_CONFIG_SECTION_ALL | ProviderId;
export const AI_CONFIG_ALL_LABEL = "すべての AI";

/** 一覧の 3 区分（表にあるもの・表にないその他・人が直さないものやログインの証明） */
export const AI_CONFIG_TIERS = ["known", "other", "unmanaged"] as const;
export type AiConfigTier = (typeof AI_CONFIG_TIERS)[number];

/** ファイルの形式（色付け・書き方の確かめ・空で作るときの中身を決める） */
export const AI_CONFIG_FORMATS = ["json", "jsonc", "toml", "markdown", "rules", "shell", "text"] as const;
export type AiConfigFormat = (typeof AI_CONFIG_FORMATS)[number];

/** 保存した設定がいつから効くか */
export const AI_CONFIG_EFFECTS = ["next_send", "new_chat_maybe", "default"] as const;
export type AiConfigEffect = (typeof AI_CONFIG_EFFECTS)[number];

export const AI_CONFIG_EFFECT_LABELS: Record<AiConfigEffect, string> = {
  next_send: "次に送るときから効きます",
  new_chat_maybe: "多くは次に送るときから効きます（指示の文書は新しいチャットから効くことがあります）",
  default: "多くは次に送るときから効きます",
};

/** シンボリックリンクの情報 */
export interface AiConfigSymlink {
  /** リンクが指す実体のパス（行き先がないときは親の実体にファイル名を足したパス） */
  target: string;
  /** 画面に出す行き先の表示（ホームは ~ に略す） */
  display_target: string;
  /** 行き先がないリンクか */
  broken: boolean;
  /** すべての AI の全体のファイル（~/.config/agents/AGENTS.md）へのリンクか */
  is_global_all: boolean;
}

/** 一覧の 1 行 */
export interface AiConfigEntry {
  /** API で読む・書くときに渡すパス（ホームは ~/…、プロジェクトは作業場所からの相対パス、管理者は絶対パス） */
  path: string;
  /** 画面に出す短い表示名 */
  display_path: string;
  /** 役目の短い説明（表にないものは null） */
  role: string | null;
  /** ファイルの形式 */
  format: AiConfigFormat;
  /** この行の効く範囲（リンクは置き場と実体の厳しいほう） */
  scope: AiConfigScope;
  /** 3 区分 */
  tier: AiConfigTier;
  /** ディスクに実物があるか（表にあるファイルで未作成・削除済みなら false） */
  exists: boolean;
  /** フォルダか（スキルフォルダ・たたむフォルダなど） */
  is_dir: boolean;
  /** 1MB 超などで編集できないか */
  too_large: boolean;
  /** 読むだけか（管理者の設定・大きすぎるファイル） */
  read_only: boolean;
  /** リンクなら詳細、通常ファイルなら null */
  symlink: AiConfigSymlink | null;
  /** このファイルを読むほかの AI（共用表示用） */
  shared_with: ProviderId[];
  /** 優先の決まりで読まれていないか（例: CLAUDE.md があるときの AGENTS.md） */
  unread: boolean;
  /** 優先・管理者の上書き・作成時の知らせ */
  notices: string[];
  /** 管理者設定が同じキーを上書きしているか */
  overridden_by_managed: boolean;
  /** CLI が起動時に自分で書き換えるファイルか（保存時は変えたキーだけ重ねる） */
  merge_on_save: boolean;
  /** 前の中身の写しがあるか */
  has_snapshots: boolean;
  /** 削除済みで写しから戻せるか（表にないその他を消したあとの「消したファイル」行など） */
  deleted_restorable: boolean;
  /** フォルダごと作る行のときの作成ルール（例: skills/<名>/SKILL.md） */
  create_folder_template: { dir: string; child_file: string; label: string } | null;
  /** 作る前に出す注意文（優先が変わる・信頼の確かめが出るなど） */
  create_warnings: string[];
  /** 消すリンクの元の行き先（消したリンクを「作る」で作り直すときに表示） */
  remembered_link_target: string | null;
}

/** 1 つの AI の中の 1 つの範囲のまとまり */
export interface AiConfigScopeGroup {
  scope: AiConfigScope;
  label: string;
  known: AiConfigEntry[];
  other: AiConfigEntry[];
  /** その他が上限を超えて省略された件数 */
  other_more: number;
  unmanaged: AiConfigEntry[];
  /** すべてのプロジェクトの分で消された「その他」のファイル・リンク */
  deleted: AiConfigEntry[];
}

/** AI ごとの欄（先頭は「すべての AI」） */
export interface AiConfigSection {
  id: AiConfigSectionId;
  label: string;
  /** CLI が入っているか（「すべての AI」は true） */
  installed: boolean;
  /** CLI がなく置き場のフォルダだけあるので下にたたむか */
  collapsed: boolean;
  groups: AiConfigScopeGroup[];
}

/** 一覧の応答 */
export interface AiConfigList {
  sections: AiConfigSection[];
  worktree: string | null;
  is_common: boolean;
  /** いま作業中のチャットの数（保存後の知らせに添える） */
  busy_chats: number;
}

/** 開いたファイルの中身と属性 */
export interface AiConfigFileContent {
  path: string;
  display_path: string;
  real_path: string;
  scope: AiConfigScope;
  format: AiConfigFormat;
  content: string;
  hash: string;
  read_only: boolean;
  too_large: boolean;
  /** 秘密の値を伏せて出すか（すべてのプロジェクト・管理者の分だけ true） */
  mask_secrets: boolean;
  /** CLI が書くファイルか（直した所だけ重ねて保存） */
  merge_on_save: boolean;
  effect: AiConfigEffect;
  notices: string[];
  /** 管理者設定に上書きされているトップレベルキー */
  overridden_keys: string[];
  shared_with: ProviderId[];
  symlink: AiConfigSymlink | null;
  /** 空のスキルファイル（先頭に frontmatter がなく AI に読まれない）か */
  is_empty_skill: boolean;
  /** このファイルを参照しているリンクの送り元 AI（消すときの確かめ文に使う） */
  linked_by: ProviderId[];
}

/** 保存の応答 */
export interface AiConfigSaveResult {
  hash: string;
  /** 重ね合わせて保存したあとの最新の中身（画面へ反映するため） */
  content: string;
  effect: AiConfigEffect;
  busy_chats: number;
}

/** 作る応答 */
export interface AiConfigCreateResult {
  path: string;
  display_path: string;
  scope: AiConfigScope;
  created_link: boolean;
}

/** 消す応答 */
export interface AiConfigDeleteResult {
  /** 削除の種類: snapshot=写しの置き場、trash=ゴミ箱、symlink=リンクだけ削除 */
  kind: "snapshot" | "trash" | "symlink";
  trash_id: string | null;
  snapshot_id: string | null;
}

/** 前の中身の写しの 1 件 */
export interface AiConfigSnapshotMeta {
  id: string;
  saved_at: string;
  initial: boolean;
  deleted: boolean;
  size: number;
  /** フォルダ削除の写しなら中のファイル数 */
  dir_files: number | null;
  /** 1MB 超やバイナリで戻せないファイル名 */
  unrestorable_files: string[];
}

/** 前の中身の写しの中身 */
export interface AiConfigSnapshotContent {
  meta: AiConfigSnapshotMeta;
  content: string;
}

/** 写しから戻す応答 */
export interface AiConfigRestoreResult {
  path: string;
  hash: string | null;
}
