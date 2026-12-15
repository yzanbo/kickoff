// 一覧の組み立ての補助（フォルダの探索・プロジェクト内の指示の文書・管理者キー比較・優先判定）
import fs from "node:fs";
import path from "node:path";
import {
  AI_CONFIG_RULES,
  PROJECT_INSTRUCTION_FILENAMES,
  SKIP_PROJECT_SUBPATHS,
  isUnmanagedName,
} from "@shared/aiConfig/rules";
import type { AiConfigScope } from "@shared/aiConfig/types";
import type { ProviderId } from "@shared/settings/types";
import { parseConfig } from "@/features/projectTrust/core/index";
import { toApiPath } from "@/foundation/core/system/paths";
import { AI_CONFIG_MAX_BYTES, inspectPath, type PathEnv } from "./paths";

/** その他をたどる深さの上限と 1 フォルダあたりの上限 */
export const OTHER_MAX_DEPTH = 4;
export const OTHER_MAX_PER_DIR = 200;

/** Git でないプロジェクトで指示の文書を探すときに飛ばすフォルダ名 */
const DEFAULT_IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "build", "out"]);

/** 安全にフォルダ直下を名前順で読む */
export function readDirSorted(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** 安全に UTF-8 テキストを読む（上限超えや読めないときは null） */
export function safeReadText(absPath: string, maxBytes = AI_CONFIG_MAX_BYTES): string | null {
  try {
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return fs.readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
}

/** 設定ファイル（JSON・TOML）のトップレベルキー一覧を取得（比べられない形式・壊れた場合は null） */
export function topLevelKeysOf(absPath: string, format: "json" | "toml"): Set<string> | null {
  const text = safeReadText(absPath);
  if (text === null) return null;
  const parsed = parseConfig(text, format);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return new Set(Object.keys(parsed as Record<string, unknown>));
}

/** dir_glob 用にフォルダ内の対象ファイル一覧を返す（recursive=true ならサブフォルダも含む） */
export function readDirGlob(baseAbs: string, ext?: string, recursive = false): string[] {
  const out: string[] = [];
  const walk = (dirAbs: string, depth: number) => {
    for (const entry of readDirSorted(dirAbs)) {
      const full = path.join(dirAbs, entry.name);
      if (isUnmanagedName("", entry.name)) continue;
      const info = inspectPath(full);
      if (info.isDir) {
        if (recursive && !info.isSymlink && depth < OTHER_MAX_DEPTH) walk(full, depth + 1);
        continue;
      }
      if (!info.exists) continue;
      if (!ext || entry.name.endsWith(ext)) out.push(full);
    }
  };
  if (inspectPath(baseAbs).isDir) walk(baseAbs, 1);
  return out.sort();
}

/** 管理者設定ファイルが持つトップレベルキーを AI ごとに集める（初期値のみのルールは除外） */
export function collectManagedKeys(
  provider: ProviderId,
  resolveRulePath: (rulePath: string) => string = (p) => p,
): { keys: Set<string>; hasOpaqueManaged: boolean } {
  const keys = new Set<string>();
  let hasOpaqueManaged = false;
  for (const rule of AI_CONFIG_RULES) {
    if (rule.provider !== provider || rule.scope !== "managed" || rule.overridesLowerScopes === false) continue;
    const ruleAbs = resolveRulePath(rule.path);
    if (rule.kind === "file") {
      const info = inspectPath(ruleAbs);
      if (!info.exists || info.isDir) continue;
      if (rule.format === "json" || rule.format === "toml") {
        const k = topLevelKeysOf(info.realPath, rule.format);
        if (k) for (const name of k) keys.add(name);
        else hasOpaqueManaged = true;
      } else {
        hasOpaqueManaged = true;
      }
    } else if (rule.kind === "dir_glob") {
      for (const full of readDirGlob(ruleAbs, rule.ext, rule.recursive === true)) {
        const info = inspectPath(full);
        if (!info.exists || info.isDir) continue;
        if (rule.format === "json" || rule.format === "toml") {
          const k = topLevelKeysOf(info.realPath, rule.format);
          if (k) for (const name of k) keys.add(name);
          else hasOpaqueManaged = true;
        }
      }
    }
  }
  return { keys, hasOpaqueManaged };
}

/** 対象ファイルが管理者キーで上書きされているキー一覧を返す */
export function findOverriddenKeys(absPath: string, format: string, managed: { keys: Set<string>; hasOpaqueManaged: boolean }): string[] {
  if (managed.keys.size === 0) return [];
  if (format !== "json" && format !== "toml") return [];
  const own = topLevelKeysOf(absPath, format);
  if (!own) return [];
  const hits: string[] = [];
  for (const k of own) if (managed.keys.has(k)) hits.push(k);
  return hits.sort();
}

/**
 * Claude が CLAUDE.md と AGENTS.md の両方を読む設定（instructionFiles）になっているか調べる。
 * 設定が両方読み（agents を含む配列・"both" 等）なら、CLAUDE.md があっても AGENTS.md を「読まれていない」にしない
 */
export function claudeReadsBothInstructions(env: PathEnv): boolean {
  const candidates = [
    path.join(env.homeDir, ".claude", "settings.json"),
    ...(env.workdir ? [path.join(env.workdir, ".claude", "settings.json"), path.join(env.workdir, ".claude", "settings.local.json")] : []),
  ];
  for (const file of candidates) {
    const text = safeReadText(file);
    if (!text) continue;
    const parsed = parseConfig(text, "json");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const val = (parsed as Record<string, unknown>).instructionFiles;
    if (typeof val === "string" && /both|all/i.test(val)) return true;
    if (Array.isArray(val) && val.some((v) => typeof v === "string" && /agents/i.test(v)) && val.some((v) => typeof v === "string" && /claude/i.test(v))) {
      return true;
    }
  }
  return false;
}

/** プロジェクトのサブフォルダ（直下を除く）にある指示の文書を探索する（Git が無視するフォルダだけ除外、無視するファイルは除かない） */
export function findNestedInstructions(workdir: string, gitIgnoredDirs?: ReadonlySet<string>): { relPath: string; fileName: (typeof PROJECT_INSTRUCTION_FILENAMES)[number] }[] {
  const wanted = new Set<string>(PROJECT_INSTRUCTION_FILENAMES);
  const found: { relPath: string; fileName: (typeof PROJECT_INSTRUCTION_FILENAMES)[number] }[] = [];
  const maxEntries = 500;

  const walk = (absDir: string, relDir: string, depth: number) => {
    if (depth > 8 || found.length >= maxEntries) return;
    for (const entry of readDirSorted(absDir)) {
      if (found.length >= maxEntries) return;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
        if (SKIP_PROJECT_SUBPATHS.has(rel)) continue;
        if (gitIgnoredDirs?.has(rel) || gitIgnoredDirs?.has(`${rel}/`)) continue;
        // 置き場フォルダ（.claude・.agents 等）の中は表・その他で扱うので、指示の文書探索は通常フォルダだけ
        if (depth === 0 && entry.name.startsWith(".")) continue;
        walk(path.join(absDir, entry.name), rel, depth + 1);
      } else if (depth > 0 && wanted.has(entry.name)) {
        found.push({ relPath: toApiPath(rel), fileName: entry.name as (typeof PROJECT_INSTRUCTION_FILENAMES)[number] });
      }
    }
  };
  walk(workdir, "", 0);
  return found;
}

/** 置き場フォルダ内を走査して ②「その他」と ③「たたむもの」を集める */
export interface WalkedPlace {
  other: { absPath: string; relFromBase: string }[];
  otherMore: number;
  unmanaged: { absPath: string; name: string; isDir: boolean }[];
}

export function walkPlaceDir(
  placeAbs: string,
  dirKey: string,
  knownAbsPaths: ReadonlySet<string>,
  scope: AiConfigScope,
  workdir: string | null,
): WalkedPlace {
  const other: { absPath: string; relFromBase: string }[] = [];
  const unmanaged: { absPath: string; name: string; isDir: boolean }[] = [];
  let otherMore = 0;

  const walk = (curAbs: string, relPrefix: string, depth: number) => {
    const entries = readDirSorted(curAbs);
    let shownInDir = 0;
    for (const entry of entries) {
      const childAbs = path.join(curAbs, entry.name);
      const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const checkKey = relPrefix ? `${dirKey}/${relPrefix}` : dirKey;
      // ③ 人が直さないもの・ログインの証明（直下と登録済みサブキーで判定し、中はたどらない）
      if (isUnmanagedName(checkKey, entry.name)) {
        if (depth === 1) unmanaged.push({ absPath: childAbs, name: entry.name, isDir: entry.isDirectory() });
        continue;
      }
      // プロジェクトの除外パス（.claude/worktrees）
      if (scope === "project" && workdir) {
        const projRel = toApiPath(path.relative(workdir, childAbs));
        if (SKIP_PROJECT_SUBPATHS.has(projRel)) continue;
      }
      const info = inspectPath(childAbs);
      if (info.isDir) {
        if (!info.isSymlink && depth < OTHER_MAX_DEPTH) walk(childAbs, childRel, depth + 1);
        continue;
      }
      if (knownAbsPaths.has(childAbs) || (!info.isSymlink && knownAbsPaths.has(info.realPath))) continue;
      if (shownInDir >= OTHER_MAX_PER_DIR) {
        otherMore++;
        continue;
      }
      shownInDir++;
      other.push({ absPath: childAbs, relFromBase: childRel });
    }
  };

  if (inspectPath(placeAbs).isDir) walk(placeAbs, "", 1);
  return { other, otherMore, unmanaged };
}
