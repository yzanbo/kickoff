// 保存（⌘S）が指紋で断られる前に、上の機能に中身を当て直してもらう登録先。会議の録音は、利用者が開いたあとにコアが書き足した操作
// （話者の差し込み・遅れて届いた文）を利用者の文に当て直す（どれも繰り返しても同じになる操作なので、二重にならない）。どの登録も当て直せなければ 409（利用者に読み直してもらう）
import { firstAnswer } from "@shared/foundation/firstAnswer";
import type { NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";

/** 断られた保存（content は利用者が送った文、baseHash は開いたときの指紋） */
export interface NoteSaveConflict {
  project: Project;
  area: NoteArea;
  path: string;
  content: string;
  baseHash: string;
}

/** 当て直した中身を返す（自分のノートでなければ null） */
export type NoteSaveMerge = (e: NoteSaveConflict) => string | null;

export function createNoteSaveMerges() {
  const merges: NoteSaveMerge[] = [];
  return {
    add: (fn: NoteSaveMerge) => void merges.push(fn),
    /** 最初に当て直せた登録の中身（どれも当て直せなければ null） */
    merge: (e: NoteSaveConflict): string | null => firstAnswer(merges, (fn) => fn(e)),
  };
}
