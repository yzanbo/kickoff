// 引っ越したあとの、画面の保存（localStorage・sessionStorage）の付け替え。画面の部品を読み込む前に 1 回流す（部品の中には、読み込んだときに保存した値を読むものがあるため）。
// 同じものを 2 回当てても変わらないので、いくつものウィンドウが同時に流してもよい
import { movedPath, NO_MOVES } from "@shared/folderMove/pathMap";
import { movedPromptFileNames } from "@shared/folderMove/promptNames";
import { areaBeforeOf, movedTextPaths, oldPathsOf, type OldPaths } from "@shared/folderMove/textPaths";
import type { FolderMovedProject, FolderMoveMarks, FolderMovePaths } from "@shared/folderMove/types";
import { isRecord } from "@shared/foundation/record";
import { noteKeyPath, noteOfKeyPath } from "@shared/notes/areas";
import { onServerOpen } from "@/foundation/ui/api/events";
import { readSetting, storedIds, writeSetting, type Setting, type SettingFamily } from "@/foundation/ui/storage";
import type { StorageGroup } from "@/foundation/ui/storage/groups";
import { folderMoveApi } from "./api";
import { storage } from "./storage";
import { STORAGE_RULES, type StorageRule } from "./storageRules";

/** 印とパスの答えを待つ時間（つながらないときに、画面を出すのを待たせすぎない） */
const ANSWER_TIMEOUT_MS = 3000;

type StoredArea = Setting<unknown>["area"];
const AREAS: readonly StoredArea[] = ["local", "session"];

interface ProjectPaths {
  moved: FolderMovedProject;
  /** 相対のパスを引く置き場（ふつうのノートが先） */
  own: OldPaths[];
}

/** 値 1 つを直す関数（projectId は値の持ち主。分からなければ null） */
function createEditor(data: FolderMovePaths) {
  const areasOf = new Map(data.projects.map((p) => [p, p.areas.map((a) => ({ ...a, paths: oldPathsOf(a.pairs) }))]));
  const projects = new Map<number, ProjectPaths>(data.projects.map((moved) => [moved.id, { moved, own: areasOf.get(moved)!.map((a) => a.paths) }]));
  const areaBefore = areaBeforeOf([...areasOf.values()].flat().flatMap((a) => a.roots.map((root) => ({ root, paths: a.paths }))));
  const hashes = new Map(data.note_hashes);
  const text = (projectId: number | null, value: string) => movedTextPaths(value, (projectId !== null && projects.get(projectId)?.own) || [], areaBefore);

  /** 中のどの文字にも edit を当てる（変わらなければ同じ値を返す）。プロジェクトの番号を持つものの中は、そのプロジェクトのものとして直す */
  const deep = (projectId: number | null, value: unknown, edit: (projectId: number | null, text: string) => string): unknown => {
    if (typeof value === "string") return edit(projectId, value);
    if (Array.isArray(value)) {
      const next = value.map((v) => deep(projectId, v, edit));
      return next.every((v, i) => v === value[i]) ? value : next;
    }
    if (!isRecord(value)) return value;
    const owner = typeof value.projectId === "number" ? value.projectId : projectId;
    const entries = Object.entries(value).map(([key, v]) => [key, deep(owner, v, edit)] as const);
    return entries.every(([key, v]) => v === value[key]) ? value : Object.fromEntries(entries);
  };

  /** 置き場を含めたノートのパス（noteKeyPath）を直す */
  const keyPath = (projectId: number | null, value: string): string => {
    const areas = projects.get(projectId ?? -1)?.moved.areas;
    if (!areas) return value;
    const { area, path } = noteOfKeyPath(value);
    return noteKeyPath(area, movedPath(area, areas.find((a) => a.area === area)?.moves ?? NO_MOVES, path));
  };

  /** ⌘K で選んだ行の鍵（種類・プロジェクト・ID・作業場所の列を、JSON の文字にしたもの） */
  const pickKey = (_: number | null, value: string): string => {
    if (!value.startsWith("[")) return value;
    try {
      const key: unknown = JSON.parse(value);
      return Array.isArray(key) ? JSON.stringify(deep(typeof key[1] === "number" ? key[1] : null, key, text)) : value;
    } catch {
      return value;
    }
  };

  /** 指紋の組をたどる（文を 2 回直したノートは、組が続いている） */
  const hash = (value: string): string => {
    const seen = new Set<string>();
    let at = value;
    while (!seen.has(at)) {
      seen.add(at);
      at = hashes.get(at) ?? at;
    }
    return at;
  };

  return {
    keyPath,
    value(rule: StorageRule, projectId: number | null, value: unknown): unknown {
      if (rule.edit === "none") return value;
      if (rule.edit === "path") return deep(projectId, value, keyPath);
      if (rule.edit === "text") return deep(projectId, value, text);
      if (rule.edit === "prompt") return deep(projectId, value, (id, v) => movedPromptFileNames(text(id, v)));
      if (rule.edit === "picks") return deep(projectId, value, pickKey);
      if (!isRecord(value) || typeof value.hash !== "string") return value;
      const next = hash(value.hash);
      return next === value.hash ? value : { ...value, hash: next };
    },
  };
}

/** ID を替えて値を移す（新しい ID に書けたら、前の ID を消す。容量が足りずに書けなければ、先に消して入れ替える） */
function moveId(family: SettingFamily<unknown>, from: string, to: string, value: unknown): void {
  const [old, next] = [family(from), family(to)];
  const clear = () => writeSetting(old, family.shape.initial);
  if (writeSetting(next, value)) {
    clear();
    return;
  }
  const kept = readSetting(old);
  clear();
  if (!writeSetting(next, value)) writeSetting(old, kept);
}

/** 付け替える決まりと、その保存（area を渡せば、その保存先のものだけ） */
const ruleSettings = (groups: readonly StorageGroup[], area?: StoredArea) =>
  STORAGE_RULES.flatMap((rule) => {
    const setting = groups.find((g) => g.namespace === rule.group)?.settings[rule.name];
    return setting && (area === undefined || setting.area === area) ? [{ rule, setting }] : [];
  });

/** その保存先に、付け替えるかもしれないものが 1 つでもあるか */
const hasStored = (groups: readonly StorageGroup[], area: StoredArea): boolean =>
  ruleSettings(groups, area).some(({ setting }) => (typeof setting === "function" ? storedIds(setting as SettingFamily<unknown>).length > 0 : readSetting(setting as Setting<unknown>) !== setting.initial));

/** 保存を付け替える（1 つでも変えたら true。area を渡せば、その保存先のものだけ） */
export function moveStored(groups: readonly StorageGroup[], data: FolderMovePaths, area?: StoredArea): boolean {
  const editor = createEditor(data);
  const projectOfChat = new Map(data.projects.flatMap((p) => p.chat_ids.map((id) => [id, p.id] as const)));
  let changed = false;
  for (const { rule, setting } of ruleSettings(groups, area)) {
    if (typeof setting !== "function") {
      const value = readSetting(setting);
      const next = editor.value(rule, null, value);
      if (next !== value) changed = writeSetting(setting as Setting<unknown>, next) || changed;
      continue;
    }
    const family = setting as SettingFamily<unknown>;
    for (const id of storedIds(family)) {
      // 「12」「12:種類」「12:タスク/…」の頭の番号（新しい定型文の書きかけは「new:12」）
      const number = Number(/^(?:new:)?(\d+)(?::|$)/.exec(id)?.[1] ?? Number.NaN);
      const projectId = rule.id === "chat" ? (projectOfChat.get(number) ?? null) : rule.id === "project" || id.startsWith("new:") ? number : null;
      const value = readSetting(family(id));
      const next = editor.value(rule, projectId, value);
      const to = rule.keyPath ? movedId(rule, id, projectId, editor) : id;
      if (to === id && next === value) continue;
      if (to === id) writeSetting(family(id), next);
      // 新しい ID にもう書きかけがあれば、そちらを残す（前のものも消さない）
      else if (readSetting(family(to)) === family.shape.initial) moveId(family, id, to, next);
      else continue;
      changed = true;
    }
  }
  return changed;
}

/** 「プロジェクト:ノートのパス」の ID を付け替える。コードの書きかけは、パスの前に作業場所が入る */
function movedId(rule: StorageRule, id: string, projectId: number | null, editor: ReturnType<typeof createEditor>): string {
  if (rule.edit === "none") return String(editor.value({ ...rule, edit: "text" }, projectId, id));
  const cut = id.indexOf(":") + 1;
  return cut === 0 ? id : id.slice(0, cut) + editor.keyPath(projectId, id.slice(cut));
}

/** 覚えている印と違うプロジェクト */
const changedIn = (marks: FolderMoveMarks, known: FolderMoveMarks): Set<number> => new Set(Object.keys(marks).filter((id) => marks[id] !== known[id]).map(Number));

interface Plan {
  marks: FolderMoveMarks;
  /** 付け替える（1 つでも変えたら true）。要らなければ null */
  apply: (() => boolean) | null;
}

/** コアに聞いて、付け替えるものを決める。どちらの保存先も、印が変わったプロジェクトの分だけを直す（引っ越したあとに書いた文に、前の決まりを当てない） */
async function plan(groups: readonly StorageGroup[]): Promise<Plan> {
  const known = { local: storage.settings.applied, session: storage.settings.appliedHere };
  const marks = await folderMoveApi("GET /api/folder-move/marks");
  const left = AREAS.map((area) => ({ area, ids: changedIn(marks, readSetting(known[area])) })).filter(({ ids }) => ids.size > 0);
  if (left.length === 0) return { marks, apply: null };
  // 新しいウィンドウの sessionStorage は空なので、パスを読まずに印だけを覚える
  const stored = left.filter(({ area }) => hasStored(groups, area));
  const data = stored.length > 0 ? await folderMoveApi("GET /api/folder-move/paths") : null;
  const apply = () => {
    let changed = false;
    if (data) for (const { area, ids } of stored) changed = moveStored(groups, { ...data, projects: data.projects.filter((p) => ids.has(p.id)) }, area) || changed;
    const done = data ? Object.fromEntries(data.projects.map((p) => [String(p.id), p.mark])) : marks;
    for (const { area } of left) writeSetting(known[area], done);
    return changed;
  };
  return { marks, apply };
}

/** 画面の部品を読み込む前に 1 回。答えが遅ければ待たずに進め、あとで付け替えたら読み込み直す（prepareStorage と同じ決まり）。読み込んだときの印を返す（聞けなければ null） */
export async function applyFolderMoves(groups: readonly StorageGroup[], { timeoutMs = ANSWER_TIMEOUT_MS }: { timeoutMs?: number } = {}): Promise<FolderMoveMarks | null> {
  const answer = plan(groups);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => (timer = setTimeout(resolve, timeoutMs, undefined)));
  const planned = await Promise.race([answer, timeout]).catch(() => null);
  clearTimeout(timer);
  if (planned !== undefined) {
    planned?.apply?.();
    return planned?.marks ?? null;
  }
  answer.then(
    (late) => {
      if (late.apply?.()) location.reload();
    },
    () => {},
  );
  return null;
}

/**
 * コアだけが起き直して引っ越したら（［もう一度］など）、画面を読み込み直す（部品が持っている前のパスで、開く・保存するのを続けないように。
 * 付け替えは、読み込み直したときの applyFolderMoves がする）。loaded は、いまの画面を読み込んだときの印（聞けていなければ、比べられないので何もしない）
 */
export function followFolderMoves(loaded: FolderMoveMarks | null): () => void {
  if (loaded === null) return () => {};
  return onServerOpen(() => {
    folderMoveApi("GET /api/folder-move/marks").then(
      (marks) => {
        if (changedIn(marks, loaded).size > 0) location.reload();
      },
      () => {},
    );
  });
}
