// AI の設定のパス解決・シンボリックリンクの検査・範囲と断る場所の判定
import fs from "node:fs";
import path from "node:path";
import {
  ALL_HOME_AI_DIRS,
  ALL_HOME_EXTRA_FILES,
  DENIED_LINK_HOME_PATHS,
  GLOBAL_ALL_FILE,
  MANAGED_AI_DIRS,
  SKIP_PROJECT_SUBPATHS,
  isUnmanagedName,
} from "@shared/aiConfig/rules";
import type { AiConfigScope, AiConfigSymlink } from "@shared/aiConfig/types";
import { isInside, pathAndReal, realPathLoose, toApiPath } from "@/foundation/core/system/paths";

/** 編集できるファイルサイズの上限（folderFiles と同じ 1MB） */
export const AI_CONFIG_MAX_BYTES = 1024 * 1024;

export interface PathEnv {
  homeDir: string;
  workdir: string | null;
  dataDir: string;
}

/** ~/… を homeDir の絶対パスへ展開する */
export function expandHome(p: string, homeDir: string): string {
  if (p === "~") return homeDir;
  if (p.startsWith("~/")) return path.join(homeDir, p.slice(2));
  return p;
}

/** 絶対パスをホームなら ~/… に縮める */
export function shortenHome(absPath: string, homeDir: string): string {
  const realHome = realPathLoose(homeDir);
  if (absPath === homeDir || absPath === realHome) return "~";
  if (absPath.startsWith(`${homeDir}/`)) return `~/${toApiPath(absPath.slice(homeDir.length + 1))}`;
  if (absPath.startsWith(`${realHome}/`)) return `~/${toApiPath(absPath.slice(realHome.length + 1))}`;
  return toApiPath(absPath);
}

/** 論理パス（~/…・作業場所からの相対・管理者絶対パス）を絶対パスへ解く */
export function toAbsPath(logicalPath: string, env: PathEnv): string | null {
  if (logicalPath === "~" || logicalPath.startsWith("~/")) return expandHome(logicalPath, env.homeDir);
  if (path.isAbsolute(logicalPath)) return path.resolve(logicalPath);
  if (!env.workdir) return null;
  return path.resolve(env.workdir, logicalPath);
}

/** 絶対パスを画面・API 用の論理パスへ戻す */
export function toLogicalPath(absPath: string, scope: AiConfigScope, env: PathEnv): string {
  if (scope === "project" && env.workdir) {
    const rel = path.relative(env.workdir, absPath);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return toApiPath(rel);
  }
  if (scope === "user") return shortenHome(absPath, env.homeDir);
  return toApiPath(absPath);
}

/** 1 つのパスのディスク上の実態とシンボリックリンク情報 */
export interface InspectedPath {
  exists: boolean;
  isSymlink: boolean;
  isDir: boolean;
  size: number;
  realPath: string;
  rawTarget: string | null;
  broken: boolean;
}

/** ディスク上のファイル・リンクを調べる（行き先のないリンクも安全に扱う） */
export function inspectPath(absPath: string): InspectedPath {
  let lstat: fs.Stats;
  try {
    lstat = fs.lstatSync(absPath);
  } catch {
    return { exists: false, isSymlink: false, isDir: false, size: 0, realPath: realPathLoose(absPath), rawTarget: null, broken: false };
  }
  if (!lstat.isSymbolicLink()) {
    return {
      exists: true,
      isSymlink: false,
      isDir: lstat.isDirectory(),
      size: lstat.size,
      realPath: realPathLoose(absPath),
      rawTarget: null,
      broken: false,
    };
  }
  let rawTarget: string | null = null;
  try {
    rawTarget = fs.readlinkSync(absPath);
  } catch {
    rawTarget = null;
  }
  const resolvedTarget = rawTarget ? path.resolve(path.dirname(absPath), rawTarget) : absPath;
  try {
    const stat = fs.statSync(absPath);
    return {
      exists: true,
      isSymlink: true,
      isDir: stat.isDirectory(),
      size: stat.size,
      realPath: fs.realpathSync(absPath),
      rawTarget,
      broken: false,
    };
  } catch {
    // 行き先のないリンク: 親のフォルダの実体にファイル名を足して比べる
    const parentReal = realPathLoose(path.dirname(resolvedTarget));
    return {
      exists: true,
      isSymlink: true,
      isDir: false,
      size: 0,
      realPath: path.join(parentReal, path.basename(resolvedTarget)),
      rawTarget,
      broken: true,
    };
  }
}

/** 絶対パスが「ホームの AI の置き場（フォルダまたは表の単独ファイル）」に含まれるか */
export function isInHomeAiPlace(absPath: string, homeDir: string): boolean {
  const candidates = pathAndReal(absPath);
  for (const dir of ALL_HOME_AI_DIRS) {
    const roots = pathAndReal(expandHome(dir, homeDir));
    if (roots.some((r) => candidates.some((c) => isInside(r, c)))) return true;
  }
  for (const file of ALL_HOME_EXTRA_FILES) {
    const targets = pathAndReal(expandHome(file, homeDir));
    if (targets.some((t) => candidates.some((c) => c === t))) return true;
  }
  return false;
}

/** 絶対パスが管理者の置き場（macOS の /etc → /private/etc も実体で比較）に含まれるか */
export function isInManagedPlace(absPath: string): boolean {
  const candidates = pathAndReal(absPath);
  for (const dir of Object.values(MANAGED_AI_DIRS)) {
    if (!dir) continue;
    const roots = pathAndReal(dir);
    if (roots.some((r) => candidates.some((c) => isInside(r, c)))) return true;
  }
  return false;
}

const PROJECT_UNMANAGED_BASES = [".claude", ".codex", ".agents", ".gemini", ".cursor"] as const;

/** 相対パスの全セグメントをたどり、途中フォルダまたはファイルが ③ 対象なら true */
function hasUnmanagedSegment(baseKey: string, relApiPath: string): boolean {
  const parts = relApiPath.split("/").filter(Boolean);
  let prefix = baseKey;
  for (const seg of parts) {
    if (isUnmanagedName(prefix, seg)) return true;
    prefix = `${prefix}/${seg}`;
  }
  return false;
}

/** 絶対パスが ③（ログインの証明・人が直さないもの）に当たるか */
export function isUnmanagedAbsPath(absPath: string, env: PathEnv): boolean {
  const realTarget = realPathLoose(absPath);
  for (const dir of ALL_HOME_AI_DIRS) {
    const abs = realPathLoose(expandHome(dir, env.homeDir));
    if (isInside(abs, realTarget) && realTarget !== abs) {
      if (hasUnmanagedSegment(dir, toApiPath(path.relative(abs, realTarget)))) return true;
    }
  }
  if (env.workdir) {
    const realWorkdir = realPathLoose(env.workdir);
    for (const sub of SKIP_PROJECT_SUBPATHS) {
      const skipAbs = realPathLoose(path.join(realWorkdir, sub));
      if (isInside(skipAbs, realTarget)) return true;
    }
    for (const rel of PROJECT_UNMANAGED_BASES) {
      const dirAbs = realPathLoose(path.join(realWorkdir, rel));
      if (isInside(dirAbs, realTarget) && realTarget !== dirAbs) {
        if (hasUnmanagedSegment(rel, toApiPath(path.relative(dirAbs, realTarget)))) return true;
      }
    }
  }
  return false;
}

/** シンボリックリンクの実体が断る場所（秘密の場所・Kickoff の保存先・③）に当たるか */
export function isDeniedTarget(realTarget: string, env: PathEnv): boolean {
  const candidates = pathAndReal(realTarget);
  for (const rel of DENIED_LINK_HOME_PATHS) {
    const roots = pathAndReal(path.join(env.homeDir, rel));
    if (roots.some((r) => candidates.some((c) => isInside(r, c)))) return true;
  }
  if (env.dataDir) {
    const dataRoots = pathAndReal(env.dataDir);
    if (dataRoots.some((r) => candidates.some((c) => isInside(r, c)))) return true;
  }
  if (isUnmanagedAbsPath(realTarget, env)) return true;
  return false;
}

export interface LinkPolicyResult {
  allowed: boolean;
  reason: string | null;
  effectiveScope: AiConfigScope;
  symlink: AiConfigSymlink | null;
  realPath: string;
}

/**
 * パスとリンクの扱い（範囲と許可/拒否）を決める。
 * リンクは「置き場」と「実体」の厳しいほうで範囲を決め、秘密の場所・Kickoff の保存先・③・プロジェクト外への逸脱は断る
 */
export function evaluateLinkPolicy(absPath: string, placeScope: AiConfigScope, env: PathEnv): LinkPolicyResult {
  const info = inspectPath(absPath);
  const globalAllReal = realPathLoose(expandHome(GLOBAL_ALL_FILE, env.homeDir));
  const symlink: AiConfigSymlink | null = info.isSymlink
    ? {
        target: info.realPath,
        display_target: shortenHome(info.realPath, env.homeDir),
        broken: info.broken,
        is_global_all: info.realPath === globalAllReal,
      }
    : null;
  if (!info.isSymlink) {
    // 作業場所がホームフォルダを含むときは、ホームの AI の置き場を優先してすべてのプロジェクト扱いにする
    const effectiveScope: AiConfigScope =
      placeScope === "managed" ? "managed" : isInHomeAiPlace(absPath, env.homeDir) ? "user" : placeScope;
    if (isDeniedTarget(info.realPath, env)) {
      return { allowed: false, reason: "このファイルはセキュリティ上の理由で開けません", effectiveScope, symlink: null, realPath: info.realPath };
    }
    return { allowed: true, reason: null, effectiveScope, symlink: null, realPath: info.realPath };
  }
  // リンクの実体が秘密の場所・Kickoff の保存先・③ に当たれば常に断る
  if (isDeniedTarget(info.realPath, env)) {
    return { allowed: false, reason: "リンク先が保護された場所のため開けません", effectiveScope: placeScope, symlink, realPath: info.realPath };
  }
  if (placeScope === "managed") {
    return { allowed: true, reason: null, effectiveScope: "managed", symlink, realPath: info.realPath };
  }
  if (placeScope === "user" || isInHomeAiPlace(absPath, env.homeDir)) {
    // ホームの AI の置き場にあるリンクは、dotfiles 等を含めてすべてのプロジェクトとして伏せて開く
    return { allowed: true, reason: null, effectiveScope: "user", symlink, realPath: info.realPath };
  }
  // プロジェクトの置き場にあるリンク: 実体がホームの AI の置き場なら user、作業場所の中なら project、それ以外は断る
  if (isInHomeAiPlace(info.realPath, env.homeDir)) {
    return { allowed: true, reason: null, effectiveScope: "user", symlink, realPath: info.realPath };
  }
  if (env.workdir && isInside(realPathLoose(env.workdir), info.realPath)) {
    return { allowed: true, reason: null, effectiveScope: "project", symlink, realPath: info.realPath };
  }
  return {
    allowed: false,
    reason: "作業場所と AI の置き場の外を指すリンクは開けません",
    effectiveScope: "project",
    symlink,
    realPath: info.realPath,
  };
}
