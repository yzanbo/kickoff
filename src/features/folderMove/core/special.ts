// 名前の決まりでは種類が分からない、前からの 3 つのタスクのファイルの行き先（中身を読んで決めた）
import { DESIGN_DIR, SPEC_DIR, TASK_ROOT } from "@shared/tasks/names";

const SPECIAL: Record<number, Record<string, string>> = {
  5: { "スマホ連携 サーバー構成の比較と案（図）.html": SPEC_DIR },
  18: { "【済】リファクタ 方針.html": SPEC_DIR, "【済】リファクタ 計画書.html": DESIGN_DIR },
  22: { "テストを軽くする 方針.html": SPEC_DIR },
};

/** そのタスクのフォルダのすぐ下のファイルの行き先（決めたものでなければ null。タスクのフォルダからの相対） */
export function specialTarget(number: number, file: string): string | null {
  const dir = SPECIAL[number]?.[file.normalize("NFC")];
  return dir === undefined ? null : `${dir}/${file}`;
}

/** この引っ越しの仕様と記録を書いたタスク。前の名前そのものの話なので、文を変えない */
const ABOUT_OLD_NAMES = `${TASK_ROOT}/0142_Kickoff が作るフォルダの名前`;

/** 文を変えないノートか（path は置き場のフォルダからの相対） */
export const keepsOldNames = (path: string): boolean => path.normalize("NFC").startsWith(ABOUT_OLD_NAMES);
