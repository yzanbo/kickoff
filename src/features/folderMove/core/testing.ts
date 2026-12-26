// 引っ越しのテストの準備: 前の名前のフォルダと、それを指す DB の行を一通り持つ保存先。同じ場所に何度でも作り直せる（途中で落とす試しを、手順の数だけ繰り返すため）
import fs from "node:fs";
import path from "node:path";
import { openTestStores, testStore, type TestStores } from "@/app/core/testing/testStore";
import { DB_FILE } from "@/foundation/core/db/db";
import { systemClock } from "@/foundation/core/clock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createNoteDirs } from "@/features/notes/core/index";
import { readMark } from "./marks";
import { runFolderMove, type FolderMoveOptions, type FolderMoveRun } from "./run";

export type WorldStores = ReturnType<typeof openTestStores>;

export interface World {
  /** 保存先（データのフォルダ） */
  dataDir: string;
  /** ノートの親フォルダ */
  notesDir: string;
  /** プロジェクト p のノートのフォルダ */
  notes: string;
  /** プロジェクト p の AI に見せないノートのフォルダ */
  hidden: string;
  /** DB を開いて使い、閉じる */
  withStores<T>(use: (store: WorldStores) => T): T;
  run(opts?: Partial<FolderMoveOptions>): Promise<FolderMoveRun>;
  /** 作った直後の中身に戻す */
  reset(): void;
  /** いまのファイル（引っ越しの記録と控えを除く。中身と更新時刻） */
  files(): Record<string, string>;
  /** パスを持つ DB の行 */
  rows(): Record<string, unknown[]>;
}

export function write(file: string, text = path.basename(file)): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, 1_700_000_000, 1_700_000_000 + (text.length % 100));
}

const PATH_ROWS: Record<string, string> = {
  chats: "SELECT id, note_path FROM chats ORDER BY id",
  outbox: "SELECT chat_id, later FROM chat_outbox ORDER BY chat_id",
  refs: "SELECT id, kind, target FROM task_refs ORDER BY id",
  connections: "SELECT id, note_path, file_path FROM db_connections ORDER BY id",
  recordings: "SELECT id, note_path, trashed FROM meeting_recordings ORDER BY id",
  images: "SELECT id, path FROM note_image_scopes ORDER BY id",
  projects: "SELECT id, reference_paths FROM projects ORDER BY id",
  trash: "SELECT id, origin, details FROM trash_items ORDER BY id",
  marks: "SELECT key FROM meta WHERE key LIKE 'folder_move:%' ORDER BY key",
};

/** 空の保存先（プロジェクト p が 1 つ）に fill で中身を入れる */
export function createWorld(fill: (w: Pick<World, "dataDir" | "notesDir" | "notes" | "hidden">, store: TestStores, projectId: number) => void): World {
  const base = tempDir({ real: true });
  const at = path.join(base, "world");
  const template = path.join(base, "template");
  const dataDir = path.join(at, "data");
  const notesDir = path.join(at, "notes");
  const notes = path.join(notesDir, "p");
  const file = path.join(dataDir, DB_FILE);
  for (const dir of [dataDir, notes, path.join(at, "repo")]) fs.mkdirSync(dir, { recursive: true });
  const withStores = <T>(use: (store: WorldStores) => T): T => {
    const store = testStore({ file });
    let waiting = false;
    try {
      const result = use(store);
      if (!(result instanceof Promise)) return result;
      waiting = true;
      return result.finally(() => store.close()) as T;
    } finally {
      if (!waiting) store.close();
    }
  };
  const hidden = withStores((store) => {
    const project = store.projects.create({ name: "p", repo_path: path.join(at, "repo"), provider: "claude" });
    store.projects.update(project.id, { note_folder: "p" });
    const dir = createNoteDirs({ projects: store.projects, notesDir: () => null, defaultDir: notesDir, dataDir }).hiddenDirOf(store.projects.get(project.id)!);
    fill({ dataDir, notesDir, notes, hidden: dir }, store, project.id);
    return dir;
  });
  fs.cpSync(at, template, { recursive: true, preserveTimestamps: true });
  return {
    dataDir,
    notesDir,
    notes,
    hidden,
    withStores,
    async run(opts = {}) {
      const store = testStore({ file });
      try {
        const log = { info: () => {}, warn: () => {}, error: () => {} };
        const paths = { dataDir, port: 0, host: "", staticDir: null, drawioEditorDir: null, appDataRoot: base, databaseId: store.databaseId };
        return await runFolderMove({ db: store.db, settings: store.settings, clock: systemClock, log, paths }, { defaultDir: notesDir, scope: "all", ...opts });
      } finally {
        store.close();
      }
    },
    reset() {
      fs.rmSync(at, { recursive: true, force: true });
      fs.cpSync(template, at, { recursive: true, preserveTimestamps: true });
    },
    files() {
      const out: Record<string, string> = {};
      const walk = (dir: string) => {
        const names = fs.readdirSync(dir, { withFileTypes: true });
        if (names.length === 0) out[`${path.relative(at, dir)}/`] = "";
        for (const e of names) {
          const p = path.join(dir, e.name);
          if (p === path.join(dataDir, "folder-move") || e.name.startsWith(DB_FILE)) continue;
          if (e.isDirectory()) walk(p);
          else out[path.relative(at, p)] = `${fs.readFileSync(p, "utf8")}@${Math.floor(fs.statSync(p).mtimeMs)}`;
        }
      };
      walk(at);
      return out;
    },
    rows: () => withStores((store) => Object.fromEntries(Object.entries(PATH_ROWS).map(([name, sql]) => [name, store.db.prepare(sql).all().map((r) => ({ ...r }))]))),
  };
}

type Rows = Pick<WorldStores, "db">;

export const chatRow = (store: Rows, projectId: number, note: string) =>
  store.db.prepare("INSERT INTO chats (project_id, title, provider, permission_mode, status, note_path) VALUES (?, 'c', 'claude', 'default', 'idle', ?)").run(projectId, note);
export const taskRow = (store: Rows, projectId: number, folder = "0001_a") => store.db.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, ?, 'spec_writing')").run(projectId, folder);
export const recordingRow = (store: Rows, projectId: number, place: "notes" | "hidden", note: string) =>
  store.db.prepare("INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source) VALUES (?, ?, ?, 'done', 'macos', 'ja', 'm', '{}')").run(projectId, place, note);

/** タスク 1 件と、それを指すチャット */
export const simpleWorld = (): World =>
  createWorld(({ notes }, store, projectId) => {
    write(path.join(notes, "タスク/0001_a/設計.md"));
    taskRow(store, projectId);
    chatRow(store, projectId, "タスク/0001_a/設計.md");
  });

/** simpleWorld の設計書の、引っ越したあとの場所 */
export const NOW = "_tasks/0001_a/_design/design.md";
export const notePaths = (w: World): string[] => w.rows().chats.map((r) => (r as { note_path: string }).note_path);

/** 済んだあとで、プロジェクトのノートのフォルダを dir に変える */
export const changeDir = (w: World, dir: string, projectId = 1) => w.withStores((store) => store.projects.update(projectId, { note_dir: dir }));
export const markOf = (w: World, projectId = 1) => w.withStores((store) => readMark(store.db, projectId));
/** 済んだ置き場 */
export const dirsOf = (w: World, projectId = 1) => markOf(w, projectId)?.dirs;
/** 1 回起動して、単位ごとの結果 */
export const stateOf = async (w: World, hooks?: FolderMoveOptions["hooks"]) => (await w.run(hooks ? { hooks } : {})).units.map((u) => u.state);

/** 前の名前のタスクが入った別のフォルダ */
export function oldPlace(w: World, name: string): string {
  const dir = path.join(w.notesDir, name);
  write(path.join(dir, "タスク/0001_a/設計.md"), name);
  write(path.join(dir, "タスク/0001_a/メモ.md"), "[設計](設計.md)");
  return dir;
}

/** ノートのフォルダ dir を使うプロジェクトを足す */
export const addProject = (w: World, name: string, dir: string, fill: (store: WorldStores, id: number) => void = () => {}) =>
  w.withStores((store) => {
    const { id } = store.projects.create({ name, repo_path: path.join(w.dataDir, "..", `repo-${name}`), provider: "claude" });
    store.projects.update(id, { note_dir: dir });
    fill(store, id);
    return id;
  });

/** いまの DB を控えに取る（返す関数で、その控えに戻す） */
export function keepDb(w: World): () => void {
  const file = path.join(w.dataDir, DB_FILE);
  const kept = fs.readFileSync(file);
  return () => {
    for (const suffix of ["-wal", "-shm"]) fs.rmSync(file + suffix, { force: true });
    fs.writeFileSync(file, kept);
  };
}

/** name の区切りで止める（crashed なら、強制終了と同じ） */
export function stopAt(stop: string, { crashed = false, before = () => {} }: { crashed?: boolean; before?: () => void } = {}) {
  const hooks = {
    crashed: false,
    point(name: string) {
      if (name !== stop) return;
      before();
      hooks.crashed = crashed;
      throw new Error("止める");
    },
  };
  return hooks;
}
