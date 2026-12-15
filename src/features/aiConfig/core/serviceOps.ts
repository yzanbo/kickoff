// AI の設定の作成・削除・写し取得・復元（service.ts から分離して 300 行以内に保つ）
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  AI_CONFIG_RULES,
  PROJECT_AI_DIRS,
  PROJECT_INSTRUCTION_FILENAMES,
  SKIP_PROJECT_SUBPATHS,
  emptyContentFor,
  isUnmanagedName,
} from "@shared/aiConfig/rules";
import type {
  AiConfigCreateResult,
  AiConfigDeleteResult,
  AiConfigRestoreResult,
  AiConfigScope,
  AiConfigSnapshotContent,
  AiConfigSnapshotMeta,
} from "@shared/aiConfig/types";
import type { Project } from "@shared/projects/types";
import type { TrashApi } from "@/features/trash/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { isInside, realPathLoose, toApiPath } from "@/foundation/core/system/paths";
import { contentHash, writeAtomicPreserveMode } from "./merge";
import {
  AI_CONFIG_MAX_BYTES,
  evaluateLinkPolicy,
  inspectPath,
  isDeniedTarget,
  isInHomeAiPlace,
  isUnmanagedAbsPath,
  toAbsPath,
  toLogicalPath,
  type PathEnv,
} from "./paths";
import { resolveRequestedConfig, type ScanResult } from "./scan";
import type { AiConfigSnapshotStore } from "./snapshots";
import type { AiConfigWatcher } from "./watcher";

export interface OpsContext {
  snapshots: AiConfigSnapshotStore;
  watcher: AiConfigWatcher;
  trash: Pick<TrashApi, "putPath">;
}

/** フォルダ名（スキル名など）の安全確認 */
function validateFolderName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed === "." || trimmed === ".." || /[\\/\0]/.test(trimmed)) {
    throw new Invalid("フォルダ名にスラッシュや使えない文字は入れられません");
  }
  return trimmed;
}

/** ファイル・スキルフォルダ・記憶リンクを新しく作る */
export async function createConfigFile(
  ctx: OpsContext,
  scan: ScanResult,
  env: PathEnv,
  rawPath: string,
  folderName?: string,
): Promise<AiConfigCreateResult> {
  // フォルダごと作る行（skills/<名>/SKILL.md）
  if (folderName !== undefined) {
    const safeName = validateFolderName(folderName);
    const tplEntry = scan.list.sections
      .flatMap((s) => s.groups)
      .flatMap((g) => g.known)
      .find((e) => e.create_folder_template?.dir === rawPath);
    if (!tplEntry?.create_folder_template) throw new Invalid("この場所にはフォルダを作れません");
    const baseAbs = toAbsPath(tplEntry.create_folder_template.dir, env);
    if (!baseAbs) throw new Invalid("作業場所がありません");
    const targetAbs = path.join(baseAbs, safeName, tplEntry.create_folder_template.child_file);
    if (inspectPath(targetAbs).exists) throw new Conflict("同じ名前のスキルがすでにあります");
    const content = emptyContentFor(tplEntry.format);
    ctx.watcher.noteOwnWrite(targetAbs, contentHash(content));
    await writeAtomicPreserveMode(targetAbs, content);
    const logical = toLogicalPath(targetAbs, tplEntry.scope, env);
    return { path: logical, display_path: logical, scope: tplEntry.scope, created_link: false };
  }

  const resolved = resolveRequestedConfig(scan, rawPath, env);
  if (!resolved) {
    // 削除済みその他リンクの作り直しを確認
    const abs = toAbsPath(rawPath, env);
    const rec = abs ? ctx.snapshots.rememberedLinkRecord(abs) : null;
    if (abs && rec && !inspectPath(abs).exists) {
      if (isDeniedTarget(rec.target, env)) throw new Invalid("保護された場所へのリンクは作れません");
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      await fsp.symlink(rec.target, abs);
      await ctx.snapshots.forgetDeletedLink(abs);
      return { path: rawPath, display_path: rawPath, scope: rec.scope, created_link: true };
    }
    throw new Invalid("このパスには設定ファイルを作れません");
  }
  if (resolved.scope === "managed") throw new Invalid("管理者の設定は作成できません");

  const info = inspectPath(resolved.absPath);
  // 行き先のないリンクの行で「作る」を押したとき: リンクは壊さず、行き先に空のファイルを作る
  if (info.isSymlink && info.broken) {
    if (isDeniedTarget(info.realPath, env)) throw new Invalid("保護された場所には作れません");
    const content = emptyContentFor(resolved.format);
    ctx.watcher.noteOwnWrite(info.realPath, contentHash(content));
    await writeAtomicPreserveMode(info.realPath, content);
    return { path: resolved.logicalPath, display_path: resolved.displayPath, scope: resolved.scope, created_link: false };
  }
  if (info.exists) throw new Conflict("ファイルがすでにあります");

  // 消したリンクの記憶があれば、元の行き先に向けてリンクを作り直す
  const remembered = ctx.snapshots.rememberedLink(resolved.absPath);
  if (remembered && !isDeniedTarget(remembered, env)) {
    await fsp.mkdir(path.dirname(resolved.absPath), { recursive: true });
    await fsp.symlink(remembered, resolved.absPath);
    await ctx.snapshots.forgetDeletedLink(resolved.absPath);
    return { path: resolved.logicalPath, display_path: resolved.displayPath, scope: resolved.scope, created_link: true };
  }

  const content = emptyContentFor(resolved.format);
  ctx.watcher.noteOwnWrite(resolved.absPath, contentHash(content));
  await writeAtomicPreserveMode(resolved.absPath, content);
  return { path: resolved.logicalPath, display_path: resolved.displayPath, scope: resolved.scope, created_link: false };
}

/** ファイルを消す（リンクはリンクだけ・すべてのプロジェクトは写しへ・このプロジェクトはゴミ箱へ） */
export async function deleteConfigFile(
  ctx: OpsContext,
  scan: ScanResult,
  env: PathEnv,
  project: Project,
  rawPath: string,
): Promise<AiConfigDeleteResult> {
  const resolved = resolveRequestedConfig(scan, rawPath, env);
  if (!resolved) throw new Invalid("このパスは削除できません");
  if (resolved.scope === "managed") throw new Invalid("管理者の設定は削除できません");
  const info = inspectPath(resolved.absPath);
  if (!info.exists) throw new NotFound("ファイルが見つかりません");

  // リンクの行はリンクだけ消し、行き先の中身は残す。行き先は 30 日覚えて作り直せる
  if (info.isSymlink) {
    const target = info.rawTarget ? path.resolve(path.dirname(resolved.absPath), info.rawTarget) : info.realPath;
    await ctx.snapshots.rememberDeletedLink(resolved.absPath, target, resolved.logicalPath, resolved.scope);
    await fsp.unlink(resolved.absPath);
    return { kind: "symlink", trash_id: null, snapshot_id: null };
  }

  // このプロジェクトの分は Kickoff のゴミ箱へ（3 日戻せる）
  if (resolved.scope === "project") {
    const trashed = await ctx.trash.putPath(resolved.absPath, {
      kind: "file",
      projectId: project.id,
      label: resolved.displayPath,
    });
    return { kind: "trash", trash_id: trashed.id, snapshot_id: null };
  }

  // すべてのプロジェクトの分はゴミ箱に入れず、AI が読めない写しの置き場へ残して消す
  if (!info.isDir && (resolved.tooLarge || info.size > AI_CONFIG_MAX_BYTES)) {
    throw new Invalid("1MB を超えているため、この画面からは消せません");
  }
  if (info.isDir) {
    const snap = await ctx.snapshots.recordDirectoryDelete({
      realPath: resolved.realPath,
      logicalPath: resolved.logicalPath,
      scope: resolved.scope,
    });
    await fsp.rm(resolved.realPath, { recursive: true, force: true });
    return { kind: "snapshot", trash_id: null, snapshot_id: snap.id };
  }

  const content = await fsp.readFile(resolved.realPath, "utf8");
  const snap = await ctx.snapshots.recordFile({
    realPath: resolved.realPath,
    logicalPath: resolved.logicalPath,
    scope: resolved.scope,
    content,
    deleted: true,
  });
  await fsp.unlink(resolved.realPath);
  return { kind: "snapshot", trash_id: null, snapshot_id: snap.id };
}

/** 写し一覧・読み取り・復元の対象を解決する（一覧にあるものか、既存写しを持つ許可範囲内のパスのみ） */
function resolveSnapshotTarget(
  ctx: OpsContext,
  scan: ScanResult,
  env: PathEnv,
  rawPath: string,
): { realPath: string; logicalPath: string; scope: AiConfigScope } {
  const resolved = resolveRequestedConfig(scan, rawPath, env);
  if (resolved) return { realPath: resolved.realPath, logicalPath: resolved.logicalPath, scope: resolved.scope };
  const abs = toAbsPath(rawPath, env);
  if (!abs || isUnmanagedAbsPath(abs, env)) throw new Invalid("このパスの前の中身は読めません");
  const inHome = isInHomeAiPlace(abs, env.homeDir);
  const inWorkdir = env.workdir !== null && isInside(realPathLoose(env.workdir), realPathLoose(abs));
  if (!inHome && !inWorkdir) throw new Invalid("このパスの前の中身は読めません");
  const policy = evaluateLinkPolicy(abs, inHome ? "user" : "project", env);
  if (!policy.allowed) throw new Invalid(policy.reason ?? "このパスの前の中身は読めません");
  if (!ctx.snapshots.hasSnapshot(policy.realPath)) throw new Invalid("このパスの前の中身は読めません");
  return { realPath: policy.realPath, logicalPath: toLogicalPath(abs, policy.effectiveScope, env), scope: policy.effectiveScope };
}

export function listConfigSnapshots(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string): AiConfigSnapshotMeta[] {
  const target = resolveSnapshotTarget(ctx, scan, env, rawPath);
  return ctx.snapshots.list(target.realPath);
}

export async function readConfigSnapshot(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string, id: string): Promise<AiConfigSnapshotContent> {
  const target = resolveSnapshotTarget(ctx, scan, env, rawPath);
  return ctx.snapshots.read(target.realPath, id);
}

/** 写しから元に戻す（いまファイルがあれば戻す前の中身も写しに残す） */
export async function restoreConfigSnapshot(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string, id: string): Promise<AiConfigRestoreResult> {
  const target = resolveSnapshotTarget(ctx, scan, env, rawPath);
  if (target.scope === "managed") throw new Invalid("管理者の設定は戻せません");
  if (isDeniedTarget(target.realPath, env)) throw new Invalid("保護された場所には戻せません");

  const dirSnap = await ctx.snapshots.readDirSnapshot(target.realPath, id);
  if (dirSnap) {
    for (const file of dirSnap.files) {
      const dest = path.resolve(target.realPath, file.rel);
      if (!isInside(realPathLoose(target.realPath), dest)) continue;
      ctx.watcher.noteOwnWrite(dest, contentHash(file.content));
      await writeAtomicPreserveMode(dest, file.content);
    }
    return { path: target.logicalPath, hash: null };
  }

  const snap = await ctx.snapshots.read(target.realPath, id);
  // いまファイルが存在するなら、戻す直前の中身も写しに残す
  if (fs.existsSync(target.realPath)) {
    const current = await fsp.readFile(target.realPath, "utf8").catch(() => null);
    if (current !== null && current !== snap.content) {
      await ctx.snapshots.recordFile({
        realPath: target.realPath,
        logicalPath: target.logicalPath,
        scope: target.scope,
        content: current,
      });
    }
  }
  ctx.watcher.noteOwnWrite(target.realPath, contentHash(snap.content));
  const { hash } = await writeAtomicPreserveMode(target.realPath, snap.content);
  return { path: target.logicalPath, hash };
}

const PROJECT_AI_PREFIXES = new Set(Object.values(PROJECT_AI_DIRS).flat());

/** 作業場所相対パスが AI の設定一覧の対象ファイルか（③・worktrees 等を除く） */
function isProjectAiConfigRel(norm: string): boolean {
  const parts = norm.split("/").filter(Boolean);
  if (parts.length === 0) return false;
  for (const sub of SKIP_PROJECT_SUBPATHS) {
    if (norm === sub || norm.startsWith(`${sub}/`)) return false;
  }
  if (parts.some((seg) => isUnmanagedName("", seg))) return false;
  const baseName = parts[parts.length - 1]!;
  if ((PROJECT_INSTRUCTION_FILENAMES as readonly string[]).includes(baseName)) return true;
  if (PROJECT_AI_PREFIXES.has(parts[0]!) && parts.length >= 2) return true;
  return AI_CONFIG_RULES.some((rule) => {
    if (rule.scope !== "project") return false;
    if (rule.kind === "file") return norm === rule.path;
    if (rule.kind === "dir_glob") return norm.startsWith(`${rule.path}/`) && (!rule.ext || norm.endsWith(rule.ext));
    return norm.startsWith(`${rule.path}/`) && norm.endsWith("/SKILL.md");
  });
}

/** 「ファイル」のタブからの保存前に呼ばれ、AI の設定ファイルなら写しを残す */
export async function recordExternalFileWrite(snapshots: AiConfigSnapshotStore, absPath: string, env: PathEnv): Promise<void> {
  const info = inspectPath(absPath);
  if (!info.exists || info.isDir || info.size > AI_CONFIG_MAX_BYTES) return;
  if (!env.workdir) return;
  const realWorkdir = realPathLoose(env.workdir);
  if (!isInside(realWorkdir, info.realPath) || !isInside(realWorkdir, realPathLoose(absPath))) return;
  if (isDeniedTarget(info.realPath, env) || isUnmanagedAbsPath(absPath, env)) return;
  const norm = toApiPath(path.relative(env.workdir, absPath));
  if (!norm || norm.startsWith("..") || path.posix.isAbsolute(norm) || !isProjectAiConfigRel(norm)) return;
  const content = await fsp.readFile(info.realPath, "utf8").catch(() => null);
  if (content === null) return;
  await snapshots.recordFile({
    realPath: info.realPath,
    logicalPath: norm,
    scope: "project",
    content,
  });
}
