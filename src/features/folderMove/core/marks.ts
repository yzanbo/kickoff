// プロジェクトごとの済んだ印（meta の folder_move:<ID>）。DB を前の控えに戻すと印も戻るので、DB のパスだけをもう一度直せる
import type { DatabaseSync } from "node:sqlite";
import { readMeta, writeMeta } from "@/foundation/core/db/meta";

/** folders = フォルダと DB のパスを動かし終えた日時 / texts = 文の中のパスを書き換え終えた日時 */
export interface MoveMark {
  folders: string;
  texts: string | null;
}

const keyOf = (projectId: number): string => `folder_move:${projectId}`;

export function readMark(db: DatabaseSync, projectId: number): MoveMark | null {
  const text = readMeta(db, keyOf(projectId));
  return text === null ? null : (JSON.parse(text) as MoveMark);
}

export const writeMark = (db: DatabaseSync, projectId: number, mark: MoveMark): void => writeMeta(db, keyOf(projectId), JSON.stringify(mark));
