// 引っ越しの覚え（meta の表）。DB を前の控えに戻すと済んだ印も戻るので、DB のパスだけをもう一度直せる
import type { DatabaseSync } from "node:sqlite";
import type { FolderMoveStatus } from "@shared/folderMove/types";
import { readMeta, writeMeta } from "@/foundation/core/db/meta";

/**
 * プロジェクトごとの済んだ印。folders = フォルダと DB のパスを動かし終えた日時 / texts = 文の中のパスを書き換え終えた日時 / dirs = 済んだノートのフォルダ（実体のパス）。
 * あとからほかのフォルダに変えることがあるので、フォルダごとに覚える（済んだフォルダに利用者が作った「タスク」などを、引っ越しの続きと取り違えない）
 */
export interface MoveMark {
  folders: string;
  texts: string | null;
  dirs: string[];
}

const keyOf = (projectId: number): string => `folder_move:${projectId}`;

export function readMark(db: DatabaseSync, projectId: number): MoveMark | null {
  const text = readMeta(db, keyOf(projectId));
  // dirs のない印（開発版に残ったもの）は、どのフォルダで済んだか分からないので、いまのフォルダを見て決め直す
  return text === null ? null : { dirs: [], ...(JSON.parse(text) as Omit<MoveMark, "dirs"> & Partial<MoveMark>) };
}

/** ノートのフォルダ dir で済んでいるか */
export const isSettledAt = (db: DatabaseSync, projectId: number, dir: string): boolean => readMark(db, projectId)?.dirs.includes(dir) ?? false;

export const writeMark = (db: DatabaseSync, projectId: number, mark: MoveMark): void => writeMeta(db, keyOf(projectId), JSON.stringify(mark));

/** 動かすものがないフォルダなので、済んだことにする（前に済ませた日時は変えない） */
export function settleAt(db: DatabaseSync, projectId: number, dir: string, now: string): void {
  const { folders, texts, dirs } = readMark(db, projectId) ?? { folders: now, texts: now, dirs: [] };
  writeMark(db, projectId, { folders, texts, dirs: [...new Set([...dirs, dir])] });
}

const absentKey = (projectId: number): string => `folder_move_absent:${projectId}`;

/** 見つからないフォルダを、ないまま済ませると利用者が決めたか（次の引っ越しが読み、済んだら消す） */
export const isAbsent = (db: DatabaseSync, projectId: number): boolean => readMeta(db, absentKey(projectId)) !== null;

export const setAbsent = (db: DatabaseSync, projectId: number, on: boolean): void => writeMeta(db, absentKey(projectId), on ? "1" : null);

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
