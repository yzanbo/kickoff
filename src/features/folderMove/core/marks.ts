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
  /** 文の中のパスを書き換え終えた日時（鍵はノートのフォルダの実体のパス） */
  texts: Record<string, string>;
}

const MARK = "folder_move:";
const keyOf = (projectId: number): string => `${MARK}${projectId}`;

const isText = (v: unknown): v is string => typeof v === "string";

/** 読めない印は、ないものとして扱う（1 つのために、全部のプロジェクトを止めない） */
function parseMark(text: string): MoveMark | null {
  try {
    const { folders, dirs, texts } = JSON.parse(text) as Partial<Record<keyof MoveMark, unknown>>;
    if (!isText(folders) || !Array.isArray(dirs) || !dirs.every(isText)) return null;
    if (typeof texts !== "object" || texts === null || Array.isArray(texts) || !Object.values(texts).every(isText)) return null;
    return { folders, dirs, texts: texts as Record<string, string> };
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

/** どれかのプロジェクトが済ませた置き場（もう中のファイルを動かさない） */
export const settledRoots = (db: DatabaseSync): ReadonlySet<string> => new Set(readMetaValues(db, MARK).flatMap((text) => parseMark(text)?.dirs ?? []));

/** 動かすものがない置き場なので、済んだことにする（前に済ませた日時は変えない。key はノートのフォルダ） */
export function settleAt(db: DatabaseSync, projectId: number, key: string, roots: readonly string[], now: string): void {
  const { folders, dirs, texts } = readMark(db, projectId) ?? { folders: now, dirs: [], texts: {} };
  writeMark(db, projectId, { folders, dirs: [...new Set([...dirs, ...roots])], texts: { [key]: now, ...texts } });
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
