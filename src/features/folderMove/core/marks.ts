// 引っ越しの覚え（meta の表）。DB を前の控えに戻すと済んだ印も戻るので、DB のパスだけをもう一度直せる
import type { DatabaseSync } from "node:sqlite";
import type { FolderMoveStatus } from "@shared/folderMove/types";
import { readMeta, readMetaValues, writeMeta } from "@/foundation/core/db/meta";

/**
 * プロジェクトごとの済んだ印。あとからほかのフォルダに変えることがあるので、置き場（ノートのフォルダと、AI に見せないノートのフォルダ）ごとに覚える
 * （済んだ置き場に利用者が作った「タスク」などを、引っ越しの続きと取り違えない）
 */
export interface MoveMark {
  /** フォルダと DB のパスを、最後に動かし終えた日時 */
  folders: string;
  /** 済んだ置き場（実体のパス） */
  dirs: string[];
  /** dirs のうち、決まった名前のフォルダが 1 つもないまま済んだことにしたもの（ほかのプロジェクトは、済んだ置き場とみなさない。あとから前のノートを写し入れることがある） */
  empty: string[];
  /** 文の中のパスを書き換え終えた日時（鍵はノートのフォルダの実体のパス） */
  texts: Record<string, string>;
}

const MARK = "folder_move:";
const keyOf = (projectId: number): string => `${MARK}${projectId}`;

const isText = (v: unknown): v is string => typeof v === "string";

/** 読めない印は、ないものとして扱う（1 つのために、全部のプロジェクトを止めない） */
function parseMark(text: string): MoveMark | null {
  try {
    const { folders, dirs, empty, texts } = JSON.parse(text) as Partial<Record<keyof MoveMark, unknown>>;
    if (!isText(folders) || !Array.isArray(dirs) || !dirs.every(isText)) return null;
    if (typeof texts !== "object" || texts === null || Array.isArray(texts) || !Object.values(texts).every(isText)) return null;
    return { folders, dirs, empty: Array.isArray(empty) ? empty.filter(isText) : [], texts: texts as Record<string, string> };
  } catch {
    return null;
  }
}

export function readMark(db: DatabaseSync, projectId: number): MoveMark | null {
  const text = readMeta(db, keyOf(projectId));
  return text === null ? null : parseMark(text);
}

export const writeMark = (db: DatabaseSync, projectId: number, mark: MoveMark): void => writeMeta(db, keyOf(projectId), JSON.stringify(mark));

/** そのプロジェクトが、置き場 roots の全部で済んでいるか */
export function isSettledAt(db: DatabaseSync, projectId: number, roots: readonly string[]): boolean {
  const mark = readMark(db, projectId);
  return mark !== null && roots.every((root) => mark.dirs.includes(root));
}

const allMarks = (db: DatabaseSync): MoveMark[] => readMetaValues(db, MARK).flatMap((text) => parseMark(text) ?? []);

/** どれかのプロジェクトが済ませた置き場（もう中のファイルを動かさない） */
export const settledRoots = (db: DatabaseSync): ReadonlySet<string> => new Set(allMarks(db).flatMap(({ dirs, empty }) => dirs.filter((dir) => !empty.includes(dir))));

/** 動かした記録（recorded）があるのに、文を直し終えた印がまだどこにもないノートのフォルダか（ここで済みの印を付けると、残りを二度と直せない） */
export const areTextsWaiting = (db: DatabaseSync, key: string, recorded: boolean): boolean => recorded && !allMarks(db).some(({ texts }) => texts[key]);

interface Settling {
  /** ノートのフォルダ */
  key: string;
  /** 済んだことにする置き場 */
  roots: readonly string[];
  now: string;
  /** ノートのフォルダに、決まった名前のフォルダが 1 つもない */
  empty: boolean;
  /** 文も直し終えている（直すものがない） */
  textsDone: boolean;
  /** 新しい置き場なら、動かし終えた日時も変える（動かすものがなかっただけなら変えない） */
  moved: boolean;
}

/** 置き場を済んだことにする */
export function settleAt(db: DatabaseSync, projectId: number, { key, roots, now, empty, textsDone, moved }: Settling): void {
  const mark = readMark(db, projectId) ?? { folders: now, dirs: [], empty: [], texts: {} };
  const isNew = roots.some((root) => !mark.dirs.includes(root));
  // 前に中身のある形で済ませていれば、あとで空になっても、済んだ置き場のまま
  const stillEmpty = empty && roots.includes(key) && (!mark.dirs.includes(key) || mark.empty.includes(key));
  writeMark(db, projectId, {
    folders: moved && isNew ? now : mark.folders,
    dirs: [...new Set([...mark.dirs, ...roots])],
    empty: [...mark.empty.filter((dir) => dir !== key), ...(stillEmpty ? [key] : [])],
    texts: textsDone ? { [key]: now, ...mark.texts } : mark.texts,
  });
}

const absentKey = (projectId: number): string => `folder_move_absent:${projectId}`;

/** 見つからないノートのフォルダ dir を、ないまま済ませると利用者が決めたか（次の引っ越しが読み、済んだら消す。ほかのフォルダに変えたら効かない） */
export const isAbsent = (db: DatabaseSync, projectId: number, dir: string): boolean => readMeta(db, absentKey(projectId)) === dir;

export const setAbsent = (db: DatabaseSync, projectId: number, dir: string | null): void => writeMeta(db, absentKey(projectId), dir);

type Finished = NonNullable<FolderMoveStatus["finished"]>;

const FINISHED = "folder_move_finished";

/** まだ閉じていない「済んだ」知らせ。画面を開く前にもう一度起動し直しても、知らせを失わないように残す */
export function readFinished(db: DatabaseSync): Finished | null {
  const text = readMeta(db, FINISHED);
  return text === null ? null : (JSON.parse(text) as Finished);
}

/** 済んだことを、まだ閉じていない知らせに足す */
export function addFinished(db: DatabaseSync, name: string, conflicts: readonly string[]): void {
  const before = readFinished(db);
  writeFinished(db, { names: [...(before?.names ?? []), name], conflicts: [...(before?.conflicts ?? []), ...conflicts] });
}

export const writeFinished = (db: DatabaseSync, finished: Finished | null): void => writeMeta(db, FINISHED, finished && JSON.stringify(finished));
