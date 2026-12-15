// AI の設定のサービス本体（一覧・読む・書く・AI ツール用のパス解決・外からの見張り連携）
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  AiConfigCreateResult,
  AiConfigDeleteResult,
  AiConfigFileContent,
  AiConfigList,
  AiConfigRestoreResult,
  AiConfigSaveResult,
  AiConfigSnapshotContent,
  AiConfigSnapshotMeta,
} from "@shared/aiConfig/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { TrustState } from "@shared/projectTrust/types";
import type { ProviderId } from "@shared/settings/types";
import type { TrashApi } from "@/features/trash/core/index";
import type { Clock } from "@/foundation/core/clock";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { contentHash, mergeJsonThreeWay, writeAtomicPreserveMode } from "./merge";
import { AI_CONFIG_MAX_BYTES, evaluateLinkPolicy, inspectPath, isInHomeAiPlace, isInManagedPlace, toAbsPath, type PathEnv } from "./paths";
import { resolveRequestedConfig, scanAiConfig, type ScanResult } from "./scan";
import {
  createConfigFile,
  deleteConfigFile,
  listConfigSnapshots,
  readConfigSnapshot,
  recordExternalFileWrite,
  restoreConfigSnapshot,
} from "./serviceOps";
import { readGitIgnoredDirs } from "./serviceEnv";
import { AiConfigSnapshotStore } from "./snapshots";
import type { AiConfigWatcher } from "./watcher";

export interface AiConfigServiceDeps {
  homeDir?: string;
  dataDir: string;
  clock: Clock;
  watcher: AiConfigWatcher;
  trash: Pick<TrashApi, "putPath">;
  installedProviders: () => Promise<Record<ProviderId, boolean>>;
  /** CLI のインストール有無を覚える時間（ミリ秒。毎回コマンド起動を避けるため既定 60 秒） */
  installedCacheTtlMs?: number;
  trustStateOf: (projectId: number) => TrustState | null;
  busyChatsOf: (projectId: number) => number;
}

/** スキルファイル（SKILL.md）が空（または frontmatter 無しで空）か判定 */
function isEmptySkillFile(logicalPath: string, content: string): boolean {
  if (!logicalPath.endsWith("/SKILL.md") && logicalPath !== "SKILL.md") return false;
  return content.trim().length === 0;
}

export class AiConfigService {
  readonly homeDir: string;
  readonly snapshots: AiConfigSnapshotStore;
  private installedCache: { value: Record<ProviderId, boolean>; fetchedAt: number } | null = null;
  private installedInFlight: Promise<Record<ProviderId, boolean>> | null = null;
  private readonly installedCacheTtlMs: number;

  constructor(private readonly deps: AiConfigServiceDeps) {
    this.homeDir = deps.homeDir ?? os.homedir();
    this.snapshots = new AiConfigSnapshotStore(deps.dataDir, deps.clock);
    this.installedCacheTtlMs = deps.installedCacheTtlMs ?? 60_000;
  }

  private envOf(project: Project, workdir: string | null): PathEnv {
    return { homeDir: this.homeDir, workdir: isCommonProject(project) ? null : workdir, dataDir: this.deps.dataDir };
  }

  private refreshInstalledProviders(): Promise<Record<ProviderId, boolean>> {
    if (this.installedInFlight) return this.installedInFlight;
    const p = this.deps
      .installedProviders()
      .then((value) => {
        this.installedCache = { value, fetchedAt: this.deps.clock.now() };
        return value;
      })
      .finally(() => {
        if (this.installedInFlight === p) this.installedInFlight = null;
      });
    this.installedInFlight = p;
    return p;
  }

  private async getInstalledProviders(allowStale: boolean): Promise<Record<ProviderId, boolean>> {
    const cached = this.installedCache;
    if (cached) {
      const expired = this.deps.clock.now() - cached.fetchedAt >= this.installedCacheTtlMs;
      if (!expired || allowStale) {
        if (expired) void this.refreshInstalledProviders();
        return cached.value;
      }
    }
    return this.refreshInstalledProviders();
  }

  private async scanFor(project: Project, workdir: string | null, worktree: string | null, allowStaleProviders = true): Promise<{ scan: ScanResult; env: PathEnv }> {
    const isCommon = isCommonProject(project);
    const env = this.envOf(project, workdir);
    const [installedProviders, gitIgnoredDirs] = await Promise.all([
      this.getInstalledProviders(allowStaleProviders),
      env.workdir ? readGitIgnoredDirs(env.workdir) : Promise.resolve(undefined),
    ]);
    const scan = scanAiConfig({
      homeDir: this.homeDir,
      workdir: env.workdir,
      worktree: isCommon ? null : worktree,
      isCommon,
      dataDir: this.deps.dataDir,
      installedProviders,
      trustState: isCommon ? null : this.deps.trustStateOf(project.id),
      busyChats: this.deps.busyChatsOf(project.id),
      hasSnapshot: (key) => this.snapshots.hasSnapshot(key),
      deletedUserEntries: () => this.snapshots.deletedUserEntries(),
      rememberedLink: (linkAbs) => this.snapshots.rememberedLink(linkAbs),
      gitIgnoredDirs,
    });
    return { scan, env };
  }

  /** 一覧を取得し、対象の見張りを開始する */
  async list(project: Project, workdir: string | null, worktree: string | null): Promise<AiConfigList> {
    this.deps.watcher.ensureHomeWatched();
    if (!isCommonProject(project) && workdir) this.deps.watcher.watchProject(project.id, workdir);
    const { scan } = await this.scanFor(project, workdir, worktree);
    return scan.list;
  }

  /** ファイルの中身を読む（一覧にないパス・③・断るリンク先は 400） */
  async readFile(project: Project, workdir: string | null, worktree: string | null, rawPath: string): Promise<AiConfigFileContent> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    const resolved = resolveRequestedConfig(scan, rawPath, env);
    if (!resolved) throw new Invalid("このパスは AI の設定の画面からは開けません");
    if (resolved.isDir) throw new Invalid("フォルダは直接開けません");
    const info = inspectPath(resolved.absPath);
    if (!info.exists || info.broken) throw new NotFound("ファイルが見つかりません");
    if (info.size > AI_CONFIG_MAX_BYTES) {
      return {
        path: resolved.logicalPath,
        display_path: resolved.displayPath,
        real_path: resolved.realPath,
        scope: resolved.scope,
        format: resolved.format,
        content: "",
        hash: "",
        read_only: true,
        too_large: true,
        mask_secrets: resolved.scope !== "project",
        merge_on_save: false,
        effect: resolved.effect,
        notices: resolved.notices,
        overridden_keys: resolved.overriddenKeys,
        shared_with: resolved.sharedWith,
        symlink: resolved.symlink,
        is_empty_skill: false,
        linked_by: [...(scan.reverseLinks.get(resolved.realPath) ?? [])],
      };
    }
    const content = await fsp.readFile(resolved.realPath, "utf8");
    return {
      path: resolved.logicalPath,
      display_path: resolved.displayPath,
      real_path: resolved.realPath,
      scope: resolved.scope,
      format: resolved.format,
      content,
      hash: contentHash(content),
      read_only: resolved.readOnly,
      too_large: false,
      mask_secrets: resolved.scope !== "project",
      merge_on_save: resolved.mergeOnSave,
      effect: resolved.effect,
      notices: resolved.notices,
      overridden_keys: resolved.overriddenKeys,
      shared_with: resolved.sharedWith,
      symlink: resolved.symlink,
      is_empty_skill: isEmptySkillFile(resolved.logicalPath, content),
      linked_by: [...(scan.reverseLinks.get(resolved.realPath) ?? [])],
    };
  }

  /** ファイルを保存する（保存前に写しを残し、CLI が書くファイルは 3 者マージして原子的に書く） */
  async writeFile(
    project: Project,
    workdir: string | null,
    worktree: string | null,
    body: { path: string; content: string; base_hash: string | null; base_content?: string },
  ): Promise<AiConfigSaveResult> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    const resolved = resolveRequestedConfig(scan, body.path, env);
    if (!resolved) throw new Invalid("このパスには保存できません");
    if (resolved.readOnly || resolved.scope === "managed") throw new Invalid("このファイルは読むだけのため保存できません");
    if (Buffer.byteLength(body.content, "utf8") > AI_CONFIG_MAX_BYTES) throw new Invalid("ファイルが大きすぎます（1MB まで）");

    const info = inspectPath(resolved.absPath);
    if (info.isDir) throw new Invalid("フォルダには保存できません");
    const existing = info.exists && !info.broken ? await fsp.readFile(resolved.realPath, "utf8") : null;
    const currentHash = existing !== null ? contentHash(existing) : null;

    let finalContent = body.content;
    if (resolved.mergeOnSave && existing !== null && body.base_content !== undefined && currentHash !== body.base_hash) {
      const merged = mergeJsonThreeWay(body.base_content, body.content, existing);
      if (!merged.ok) {
        throw new Conflict(`ほかの変更と同じキー（${merged.conflictKeys.join("・")}）がぶつかりました`);
      }
      finalContent = merged.merged;
    } else if (body.base_hash !== null && currentHash !== null && currentHash !== body.base_hash) {
      throw new Conflict("ファイルが外から変更されています。読み直してから保存してください");
    }

    // 保存の直前に写しを残す（初回なら初めの中身も残る）
    if (existing !== null && existing !== finalContent) {
      await this.snapshots.recordFile({
        realPath: resolved.realPath,
        logicalPath: resolved.logicalPath,
        scope: resolved.scope,
        content: existing,
      });
    }

    this.deps.watcher.noteOwnWrite(resolved.realPath, contentHash(finalContent));
    const { hash } = await writeAtomicPreserveMode(resolved.realPath, finalContent);
    return { hash, content: finalContent, effect: resolved.effect, busy_chats: this.deps.busyChatsOf(project.id) };
  }

  async createFile(project: Project, workdir: string | null, worktree: string | null, body: { path: string; folder_name?: string }): Promise<AiConfigCreateResult> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    return createConfigFile({ snapshots: this.snapshots, watcher: this.deps.watcher, trash: this.deps.trash }, scan, env, body.path, body.folder_name);
  }

  async deleteFile(project: Project, workdir: string | null, worktree: string | null, rawPath: string): Promise<AiConfigDeleteResult> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    return deleteConfigFile({ snapshots: this.snapshots, watcher: this.deps.watcher, trash: this.deps.trash }, scan, env, project, rawPath);
  }

  async listSnapshots(project: Project, workdir: string | null, worktree: string | null, rawPath: string): Promise<AiConfigSnapshotMeta[]> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    return listConfigSnapshots({ snapshots: this.snapshots, watcher: this.deps.watcher, trash: this.deps.trash }, scan, env, rawPath);
  }

  async readSnapshot(project: Project, workdir: string | null, worktree: string | null, rawPath: string, id: string): Promise<AiConfigSnapshotContent> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    return readConfigSnapshot({ snapshots: this.snapshots, watcher: this.deps.watcher, trash: this.deps.trash }, scan, env, rawPath, id);
  }

  async restoreSnapshot(project: Project, workdir: string | null, worktree: string | null, rawPath: string, id: string): Promise<AiConfigRestoreResult> {
    const { scan, env } = await this.scanFor(project, workdir, worktree);
    return restoreConfigSnapshot({ snapshots: this.snapshots, watcher: this.deps.watcher, trash: this.deps.trash }, scan, env, rawPath, id);
  }

  /** 「ファイル」のタブからの保存前に呼ばれ、AI の設定ファイルなら写しを残す */
  async beforeProjectFileWrite(workdir: string, relPath: string): Promise<void> {
    const abs = path.resolve(workdir, relPath);
    await recordExternalFileWrite(this.snapshots, abs, { homeDir: this.homeDir, workdir, dataDir: this.deps.dataDir });
  }

  /** AI のツール open_ai_config が渡したパスを検証し、開く論理パスを返す */
  async resolveForAiTool(project: Project, workdir: string, rawPath: string): Promise<{ logicalPath: string; displayPath: string }> {
    const trimmed = rawPath.trim();
    if (!trimmed) throw new Error("path が空です");
    const isCommon = isCommonProject(project);
    // 共通のチャットは相対パスと、裏の作業フォルダの中の絶対パスを断る
    if (isCommon) {
      if (!trimmed.startsWith("~/") && !path.isAbsolute(trimmed)) {
        throw new Error("共通のチャットからはプロジェクトの相対パスを開けません（~/… などのすべてのプロジェクトの設定を指定してください）");
      }
      const absCheck = toAbsPath(trimmed, { homeDir: this.homeDir, workdir: null, dataDir: this.deps.dataDir });
      if (absCheck && !isInHomeAiPlace(absCheck, this.homeDir) && !isInManagedPlace(absCheck) && isInside(realPathLoose(workdir), realPathLoose(absCheck))) {
        throw new Error("共通のチャットからは作業フォルダの中のファイルを開けません");
      }
    }
    const { scan, env } = await this.scanFor(project, workdir, null);
    const resolved = resolveRequestedConfig(scan, trimmed, env);
    if (!resolved) {
      const abs = toAbsPath(trimmed, env);
      if (abs) {
        const policy = evaluateLinkPolicy(abs, isInManagedPlace(abs) ? "managed" : isInHomeAiPlace(abs, this.homeDir) ? "user" : "project", env);
        if (!policy.allowed && policy.reason) throw new Error(policy.reason);
      }
      throw new Error(`AI の設定の一覧にないパスか、開けないファイルです: ${trimmed}`);
    }
    if (resolved.isDir) throw new Error("フォルダは開けません。ファイルを指定してください");
    if (!resolved.exists || resolved.symlink?.broken) {
      throw new Error(`ファイルが存在しないため開けません: ${resolved.displayPath}`);
    }
    return { logicalPath: resolved.logicalPath, displayPath: resolved.displayPath };
  }

  /** 起動時の片付けと、初回の CLI 有無確認の先読み */
  cleanup(): void {
    void this.snapshots.cleanup();
    void this.refreshInstalledProviders().catch(() => {});
  }
}
