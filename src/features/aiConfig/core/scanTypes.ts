// 一覧の組み立てで共有する型と、1 行（AiConfigEntry・ResolvedAllowedFile）を作る部品
import {
  AI_CONFIG_SECTION_ALL,
  type AiConfigEffect,
  type AiConfigEntry,
  type AiConfigFormat,
  type AiConfigList,
  type AiConfigScope,
  type AiConfigSymlink,
} from "@shared/aiConfig/types";
import { CONFIG_PLACES, type TrustState } from "@shared/projectTrust/types";
import type { ProviderId } from "@shared/settings/types";
import {
  AI_CONFIG_MAX_BYTES,
  evaluateLinkPolicy,
  inspectPath,
  isInHomeAiPlace,
  shortenHome,
  toLogicalPath,
  type PathEnv,
} from "./paths";
import { findOverriddenKeys } from "./scanHelpers";

export interface DeletedSnapshotInfo {
  logicalPath: string;
  realPath: string;
  isLink: boolean;
  linkTarget: string | null;
}

export interface ScanOptions {
  homeDir: string;
  workdir: string | null;
  worktree: string | null;
  isCommon: boolean;
  dataDir: string;
  installedProviders: Record<ProviderId, boolean>;
  trustState: TrustState | null;
  busyChats: number;
  hasSnapshot: (realKey: string) => boolean;
  deletedUserEntries: () => DeletedSnapshotInfo[];
  rememberedLink: (linkAbsPath: string) => string | null;
  gitIgnoredDirs?: ReadonlySet<string>;
}

/** ルート・AI ツールが受け付ける 1 ファイルの解決結果 */
export interface ResolvedAllowedFile {
  logicalPath: string;
  displayPath: string;
  absPath: string;
  realPath: string;
  scope: AiConfigScope;
  format: AiConfigFormat;
  readOnly: boolean;
  tooLarge: boolean;
  mergeOnSave: boolean;
  effect: AiConfigEffect;
  notices: string[];
  overriddenKeys: string[];
  sharedWith: ProviderId[];
  symlink: AiConfigSymlink | null;
  isDir: boolean;
  exists: boolean;
  provider: ProviderId | typeof AI_CONFIG_SECTION_ALL;
}

export interface ScanResult {
  list: AiConfigList;
  /** 受け付ける論理パス → 解決情報 */
  allowedByPath: Map<string, ResolvedAllowedFile>;
  /** 受け付ける実体パス → 解決情報（リンクの行き先から直接開くとき用） */
  allowedByReal: Map<string, ResolvedAllowedFile>;
  /** 実体パス → そこへリンクしている AI 一覧（削除時の確かめ文用） */
  reverseLinks: Map<string, Set<ProviderId>>;
}

export const isTrustTriggerPath = (relPath: string): boolean =>
  CONFIG_PLACES.some((place) => relPath === place || relPath.startsWith(`${place}/`));

/** ③ たたむもの（人が直さないもの・ログインの証明）の 1 行を作る */
export function makeUnmanagedEntry(absPath: string, displayPath: string, scope: AiConfigScope, isDir: boolean, env: PathEnv): AiConfigEntry {
  return {
    path: toLogicalPath(absPath, scope, env),
    display_path: displayPath,
    role: null,
    format: "text",
    scope,
    tier: "unmanaged",
    exists: true,
    is_dir: isDir,
    too_large: false,
    read_only: true,
    symlink: null,
    shared_with: [],
    unread: false,
    notices: [],
    overridden_by_managed: false,
    merge_on_save: false,
    has_snapshots: false,
    deleted_restorable: false,
    create_folder_template: null,
    create_warnings: [],
    remembered_link_target: null,
  };
}

/** 1 つのファイル行を組み立てる（リンクの拒否判定・権限・管理者上書きを含む） */
export function buildFileEntry(args: {
  absPath: string;
  placeScope: AiConfigScope;
  tier: "known" | "other";
  role: string | null;
  format: AiConfigFormat;
  mergeOnSave: boolean;
  effect: AiConfigEffect;
  env: PathEnv;
  managed: { keys: Set<string>; hasOpaqueManaged: boolean };
  opts: ScanOptions;
  unreadableRel: ReadonlySet<string>;
}): { entry: AiConfigEntry; resolved: ResolvedAllowedFile; realPath: string } | null {
  const { absPath, placeScope, tier, role, format, mergeOnSave, effect, env, managed, opts, unreadableRel } = args;
  // ホームフォルダをプロジェクトにしたとき、ホームの AI の置き場は「すべてのプロジェクト」にだけ出す
  if (placeScope === "project" && isInHomeAiPlace(absPath, env.homeDir)) return null;
  const info = inspectPath(absPath);
  const policy = evaluateLinkPolicy(absPath, placeScope, env);
  if (info.exists && !policy.allowed) return null;
  const scope = info.exists ? policy.effectiveScope : placeScope;
  const logicalPath = toLogicalPath(absPath, placeScope, env);
  const tooLarge = info.exists && !info.isDir && info.size > AI_CONFIG_MAX_BYTES;
  const readOnly = scope === "managed" || tooLarge;
  const overriddenKeys = info.exists && !info.isDir && scope !== "managed" ? findOverriddenKeys(policy.realPath, format, managed) : [];
  const notices: string[] = [];
  if (overriddenKeys.length > 0) notices.push(`管理者の設定が勝ちます（${overriddenKeys.join("・")}）`);
  else if (scope !== "managed" && managed.hasOpaqueManaged && info.exists) notices.push("管理者の設定が勝ちます");
  if (placeScope === "project" && unreadableRel.has(logicalPath)) notices.push("設定の書き方に誤りがあるか、大きすぎて読めません");
  if (tooLarge) notices.push("1MB を超えているため見るだけです");
  if (policy.symlink?.broken) notices.push("リンクの行き先にファイルがありません");

  const createWarnings: string[] = [];
  if (!info.exists && placeScope === "project" && opts.trustState === null && isTrustTriggerPath(logicalPath)) {
    createWarnings.push("作ると、次に送るときに信頼の確かめが出ます");
  }
  const rememberedTarget = !info.exists ? opts.rememberedLink(absPath) : null;
  const entry: AiConfigEntry = {
    path: logicalPath,
    display_path: logicalPath,
    role,
    format,
    scope,
    tier,
    exists: info.exists,
    is_dir: info.isDir,
    too_large: tooLarge,
    read_only: readOnly,
    symlink: policy.symlink,
    shared_with: [],
    unread: false,
    notices,
    overridden_by_managed: overriddenKeys.length > 0 || (scope !== "managed" && managed.hasOpaqueManaged),
    merge_on_save: mergeOnSave,
    has_snapshots: opts.hasSnapshot(policy.realPath),
    deleted_restorable: false,
    create_folder_template: null,
    create_warnings: createWarnings,
    remembered_link_target: rememberedTarget ? shortenHome(rememberedTarget, env.homeDir) : null,
  };
  const resolved: ResolvedAllowedFile = {
    logicalPath,
    displayPath: logicalPath,
    absPath,
    realPath: policy.realPath,
    scope,
    format,
    readOnly,
    tooLarge,
    mergeOnSave,
    effect,
    notices: [...notices],
    overriddenKeys,
    sharedWith: [],
    symlink: policy.symlink,
    isDir: info.isDir,
    exists: info.exists,
    provider: AI_CONFIG_SECTION_ALL,
  };
  return { entry, resolved, realPath: policy.realPath };
}
