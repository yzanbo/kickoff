// AI の設定の作成・削除・写し取得・復元（service.ts から分離して 300 行以内に保つ）
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { emptyContentFor, inferFormat } from "@shared/aiConfig/rules";
import type {
  AiConfigCreateResult,
  AiConfigDeleteResult,
  AiConfigRestoreResult,
  AiConfigSnapshotContent,
  AiConfigSnapshotMeta,
} from "@shared/aiConfig/types";
import type { Project } from "@shared/projects/types";
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import type { TrashApi } from "@/features/trash/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { writeAtomicPreserveMode } from "./merge";
import { evaluateLinkPolicy, inspectPath, isDeniedTarget, toAbsPath, toLogicalPath, type PathEnv } from "./paths";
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
    const { hash } = await writeAtomicPreserveMode(targetAbs, content);
    ctx.watcher.noteOwnWrite(targetAbs, hash);
    const logical = toLogicalPath(targetAbs, tplEntry.scope, env);
    return { path: logical, display_path: logical, scope: tplEntry.scope, created_link: false };
  }

  const resolved = resolveRequestedConfig(scan, rawPath, env);
  if (!resolved) {
    // 削除済みその他リンクの作り直しを確認
    const abs = toAbsPath(rawPath, env);
    const remembered = abs ? ctx.snapshots.rememberedLink(abs) : null;
    if (abs && remembered && !inspectPath(abs).exists) {
      if (isDeniedTarget(remembered, env)) throw new Invalid("保護された場所へのリンクは作れません");
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      await fsp.symlink(remembered, abs);
      await ctx.snapshots.forgetDeletedLink(abs);
      return { path: rawPath, display_path: rawPath, scope: "user", created_link: true };
    }
    throw new Invalid("このパスには設定ファイルを作れません");
  }
  if (resolved.scope === "managed") throw new Invalid("管理者の設定は作成できません");

  const info = inspectPath(resolved.absPath);
  // 行き先のないリンクの行で「作る」を押したとき: リンクは壊さず、行き先に空のファイルを作る
  if (info.isSymlink && info.broken) {
    if (isDeniedTarget(info.realPath, env)) throw new Invalid("保護された場所には作れません");
    const content = emptyContentFor(resolved.format);
    const { hash } = await writeAtomicPreserveMode(info.realPath, content);
    ctx.watcher.noteOwnWrite(info.realPath, hash);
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
  const { hash } = await writeAtomicPreserveMode(resolved.absPath, content);
  ctx.watcher.noteOwnWrite(resolved.absPath, hash);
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

/** 写し一覧・読み取り・復元の対象を解決する（削除済みの表外ファイルも写しがあれば通す） */
function resolveSnapshotTarget(scan: ScanResult, env: PathEnv, rawPath: string): { realPath: string; logicalPath: string; scope: "managed" | "project" | "user" } {
  const resolved = resolveRequestedConfig(scan, rawPath, env);
  if (resolved) return { realPath: resolved.realPath, logicalPath: resolved.logicalPath, scope: resolved.scope };
  const abs = toAbsPath(rawPath, env);
  if (!abs) throw new Invalid("このパスの前の中身は読めません");
  const policy = evaluateLinkPolicy(abs, rawPath.startsWith("~/") ? "user" : "project", env);
  if (!policy.allowed) throw new Invalid(policy.reason ?? "このパスの前の中身は読めません");
  return { realPath: policy.realPath, logicalPath: rawPath, scope: policy.effectiveScope };
}

export function listConfigSnapshots(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string): AiConfigSnapshotMeta[] {
  const target = resolveSnapshotTarget(scan, env, rawPath);
  return ctx.snapshots.list(target.realPath);
}

export async function readConfigSnapshot(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string, id: string): Promise<AiConfigSnapshotContent> {
  const target = resolveSnapshotTarget(scan, env, rawPath);
  return ctx.snapshots.read(target.realPath, id);
}

/** 写しから元に戻す（いまファイルがあれば戻す前の中身も写しに残す） */
export async function restoreConfigSnapshot(ctx: OpsContext, scan: ScanResult, env: PathEnv, rawPath: string, id: string): Promise<AiConfigRestoreResult> {
  const target = resolveSnapshotTarget(scan, env, rawPath);
  if (target.scope === "managed") throw new Invalid("管理者の設定は戻せません");
  if (isDeniedTarget(target.realPath, env)) throw new Invalid("保護された場所には戻せません");

  const dirSnap = await ctx.snapshots.readDirSnapshot(target.realPath, id);
  if (dirSnap) {
    for (const file of dirSnap.files) {
      const dest = path.resolve(target.realPath, file.rel);
      if (!isInside(realPathLoose(target.realPath), dest)) continue;
      const { hash } = await writeAtomicPreserveMode(dest, file.content);
      ctx.watcher.noteOwnWrite(dest, hash);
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
  const { hash } = await writeAtomicPreserveMode(target.realPath, snap.content);
  ctx.watcher.noteOwnWrite(target.realPath, hash);
  return { path: target.logicalPath, hash };
}

/** 「ファイル」のタブからの保存前に呼ばれ、AI の設定ファイルなら写しを残す */
export async function recordExternalFileWrite(snapshots: AiConfigSnapshotStore, absPath: string, env: PathEnv): Promise<void> {
  const info = inspectPath(absPath);
  if (!info.exists || info.isDir || info.size > 1024 * 1024) return;
  const rel = env.workdir && isInside(realPathLoose(env.workdir), info.realPath) ? path.relative(env.workdir, absPath) : null;
  if (!rel) return;
  const norm = rel.replace(/\\/g, "/");
  const isAiConfig =
    norm === "CLAUDE.md" || norm === "CLAUDE.local.md" || norm === "AGENTS.md" || norm === "AGENTS.override.md" ||
    norm === "GEMINI.md" || norm === ".mcp.json" ||
    norm.startsWith(".claude/") || norm.startsWith(".codex/") || norm.startsWith(".agents/") ||
    norm.startsWith(".gemini/") || norm.startsWith(".cursor/") || norm.startsWith(".github/copilot");
  if (!isAiConfig) return;
  const content = await fsp.readFile(info.realPath, "utf8").catch(() => null);
  if (content === null) return;
  await snapshots.recordFile({
    realPath: info.realPath,
    logicalPath: norm,
    scope: "project",
    content,
  });
  // 拡張子判定の未使用警告防止ではなく整合のため型だけ確認
  void inferFormat(norm);
}

/** 各 AI の CLI が入っているかを非同期でまとめる補助 */
export async function readInstalledProviders(
  providers: Record<ProviderId, { status(): Promise<{ installed: boolean }> }>,
): Promise<Record<ProviderId, boolean>> {
  const entries = await Promise.all(
    PROVIDER_IDS.map(async (id) => {
      try {
        const st = await providers[id].status();
        return [id, st.installed === true] as const;
      } catch {
        return [id, false] as const;
      }
    }),
  );
  return Object.fromEntries(entries) as Record<ProviderId, boolean>;
}
