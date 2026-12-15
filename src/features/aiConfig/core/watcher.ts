// AI の設定の置き場フォルダ直下の外からの変更を見張り、SSE の ai_config_changed を流す。
// ③（人が直さない記録・キャッシュ・DB の WAL など）と Kickoff 自身の保存・一時ファイルは知らせない。ホーム直下は .claude.json、作業場所直下は .mcp.json だけ見る
import fs from "node:fs";
import path from "node:path";
import { ALL_HOME_AI_DIRS, isUnmanagedName } from "@shared/aiConfig/rules";
import type { AiConfigScope } from "@shared/aiConfig/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { Clock } from "@/foundation/core/clock";
import { realPathLoose } from "@/foundation/core/system/paths";
import { DirWatcher } from "@/foundation/core/watch/dirWatcher";
import { AI_CONFIG_TMP_PREFIX, contentHash } from "./merge";
import { expandHome, shortenHome } from "./paths";

/** プロジェクトの直下で見張る AI の置き場フォルダ */
const WATCHED_PROJECT_DIRS = [".claude", ".codex", ".agents", ".gemini", ".cursor"] as const;

/** ホームの直下以外で追加見張りする深い標準置き場（直下に設定ファイルがある） */
const EXTRA_HOME_WATCH_DIRS = ["~/.gemini/antigravity-cli", "~/.gemini/config"] as const;

interface WatchMeta {
  projectId: number | null;
  scope: AiConfigScope;
  dirAbs: string;
  /** プロジェクト見張りで SSE path に付ける作業場所からの相対接頭辞（例: ".claude"。直下なら ""） */
  relPrefix: string;
}

const APP_CONFIG_WATCH_DIRS: { dir: string; files: ReadonlySet<string> }[] = [
  { dir: "~/Library/Application Support/Code/User", files: new Set(["settings.json", "mcp.json"]) },
  { dir: "~/Library/Application Support/Cursor/User", files: new Set(["settings.json", "keybindings.json"]) },
];

/** 置き場フォルダ内の見張り対象外（一時ファイル・③ 人が直さないもの）か判定する */
function shouldIgnoreWatchedFile(dirKey: string, file: string): boolean {
  const base = path.posix.basename(file);
  const head = file.split("/")[0]!;
  if (base.startsWith(AI_CONFIG_TMP_PREFIX) || file.startsWith(AI_CONFIG_TMP_PREFIX)) return true;
  if (isUnmanagedName(dirKey, head) || isUnmanagedName(dirKey, base)) return true;
  return false;
}

export class AiConfigWatcher {
  private readonly watcher: DirWatcher<string>;
  private readonly metas = new Map<string, WatchMeta>();
  /** Kickoff 自身が直前に書いた中身のハッシュ（realPath → hash）。外からの変更と区別する */
  private readonly ownWrites = new Map<string, string>();
  /** プロジェクトごとに現在見張っている作業場所 */
  private readonly projectWorkdir = new Map<number, string>();

  constructor(
    private readonly homeDir: string,
    private readonly publish: (event: BusEvent) => void,
    clock?: Clock,
  ) {
    this.watcher = new DirWatcher<string>({
      clock,
      settleMs: 200,
      recursive: false,
      ignore: (file) => file.startsWith(AI_CONFIG_TMP_PREFIX),
      onChange: (key, files) => this.handleDirChange(key, files),
    });
  }

  /** Kickoff 自身が保存した中身の指紋を覚え、直後の見張りイベントを無視できるようにする */
  noteOwnWrite(realPath: string, hash: string): void {
    this.ownWrites.set(realPathLoose(realPath), hash);
  }

  /** ホームの AI の置き場直下・ホーム直下（.claude.json）・エディタ設定を見張り始める（後作成フォルダは再呼び出しで開始） */
  ensureHomeWatched(): void {
    const dirs = [...ALL_HOME_AI_DIRS, ...EXTRA_HOME_WATCH_DIRS];
    for (const d of dirs) {
      const abs = expandHome(d, this.homeDir);
      const key = `user:${d}`;
      this.metas.set(key, { projectId: null, scope: "user", dirAbs: abs, relPrefix: "" });
      this.watcher.watch(key, abs, { recursive: false, ignore: (file) => shouldIgnoreWatchedFile(d, file) });
    }
    for (const app of APP_CONFIG_WATCH_DIRS) {
      const abs = expandHome(app.dir, this.homeDir);
      const key = `user:${app.dir}`;
      this.metas.set(key, { projectId: null, scope: "user", dirAbs: abs, relPrefix: "" });
      this.watcher.watch(key, abs, { recursive: false, ignore: (file) => !app.files.has(file) });
    }
    // ~/.claude.json はホーム直下を名前で絞って見張る（原子的 rename でファイル単位の見張りが外れないように）
    const homeKey = "user:~/.claude.json";
    this.metas.set(homeKey, { projectId: null, scope: "user", dirAbs: this.homeDir, relPrefix: "" });
    this.watcher.watch(homeKey, this.homeDir, { recursive: false, ignore: (file) => file !== ".claude.json" });
  }

  /** プロジェクトの作業場所の AI の置き場直下と .mcp.json を見張る（作業場所が変わったら見張り直す。後作成フォルダも拾う） */
  watchProject(projectId: number, workdir: string): void {
    this.ensureHomeWatched();
    const prev = this.projectWorkdir.get(projectId);
    if (prev !== workdir) {
      this.stopProject(projectId);
      this.projectWorkdir.set(projectId, workdir);
    }

    for (const rel of WATCHED_PROJECT_DIRS) {
      const abs = path.join(workdir, rel);
      const key = `project:${projectId}:${rel}`;
      this.metas.set(key, { projectId, scope: "project", dirAbs: abs, relPrefix: rel });
      this.watcher.watch(key, abs, { recursive: false, ignore: (file) => shouldIgnoreWatchedFile(rel, file) });
    }
    const mcpKey = `project:${projectId}:.mcp.json`;
    this.metas.set(mcpKey, { projectId, scope: "project", dirAbs: workdir, relPrefix: "" });
    this.watcher.watch(mcpKey, workdir, { recursive: false, ignore: (file) => file !== ".mcp.json" });
  }

  /** プロジェクトの見張りを止める */
  stopProject(projectId: number): void {
    this.projectWorkdir.delete(projectId);
    const prefix = `project:${projectId}:`;
    for (const key of this.watcher.keys()) {
      if (key.startsWith(prefix)) this.watcher.stop(key);
    }
    for (const key of [...this.metas.keys()]) {
      if (key.startsWith(prefix)) this.metas.delete(key);
    }
  }

  /** すべての見張りを止める */
  close(): void {
    this.watcher.close();
    this.metas.clear();
    this.ownWrites.clear();
    this.projectWorkdir.clear();
  }

  private handleDirChange(key: string, files: ReadonlySet<string | null>): void {
    const meta = this.metas.get(key);
    if (!meta) return;
    const externalPaths: (string | null)[] = [];
    for (const file of files) {
      if (file === null) {
        externalPaths.push(null);
        continue;
      }
      const abs = path.join(meta.dirAbs, file);
      const real = realPathLoose(abs);
      const expected = this.ownWrites.get(real);
      if (expected) {
        try {
          const actual = contentHash(fs.readFileSync(real, "utf8"));
          if (actual === expected) {
            this.ownWrites.delete(real);
            continue;
          }
        } catch {
          // 読めなければ外から消された等なのでそのまま知らせる
        }
        this.ownWrites.delete(real);
      }
      const projectRel = meta.relPrefix ? `${meta.relPrefix}/${file}` : file;
      externalPaths.push(meta.scope === "user" ? shortenHome(abs, this.homeDir) : projectRel);
    }
    if (externalPaths.length === 0) return;
    if (externalPaths.includes(null)) {
      this.publish({ type: "ai_config_changed", project_id: meta.projectId, scope: meta.scope, path: null });
      return;
    }
    for (const p of new Set(externalPaths)) {
      this.publish({ type: "ai_config_changed", project_id: meta.projectId, scope: meta.scope, path: p });
    }
  }
}
