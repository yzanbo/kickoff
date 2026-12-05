// 巻き戻しでファイルも戻す前の一覧（FileRestoreDialog）の計算。一覧はコアの rewind-files の dry_run（Kickoff の控えから作る。どの AI でも同じ）
import type { FileRestorePlan } from "@shared/chat/fileRestore";

/** 一覧の使いみち（send: 書き直して送り直す前・files: ファイルだけを戻す前） */
export type FileRestoreMode = "send" | "files";

/** 確かめの題名 */
export const FILE_RESTORE_TITLES: Record<FileRestoreMode, string> = {
  send: "この発言から書き直して送り直しますか？",
  files: "ファイルを、この発言を送る前の状態に戻しますか？",
};

/** 確かめで選んだこと（restoreFiles: ファイルも戻す。changedElsewhere: ほかから変わったファイルのうち戻すものの絶対パス） */
export interface FileRestoreChoice {
  restoreFiles: boolean;
  changedElsewhere: string[];
}

/** 一覧に出すものがあるか（戻すものがなくても、控えなかったファイル・もうない作業場所は知らせる） */
export const hasFileLists = (plan: FileRestorePlan): boolean =>
  plan.files.length + plan.changed_elsewhere.length + plan.skipped.length + plan.missing_workplaces.length > 0;

/** 選んでいる、ほかから変わったファイル（一覧の順。一覧にない path は捨てる） */
export const chosenElsewhere = (plan: FileRestorePlan, selected: ReadonlySet<string>): string[] =>
  plan.changed_elsewhere.filter((f) => selected.has(f.path)).map((f) => f.path);

/** 戻すものがあるか（戻すファイルか、選んだほかから変わったファイル。なければ「戻す」を押せない） */
export const canRestore = (plan: FileRestorePlan, selected: ReadonlySet<string>): boolean => plan.files.length > 0 || chosenElsewhere(plan, selected).length > 0;

/** 戻すファイルの見出し（「戻すファイル（3 個。戻すと +3 −12 行）」。行の増減は戻すファイルだけの量で、足した行を戻すと消えるので作業の変更とは逆） */
export const restoreHeading = (plan: FileRestorePlan): string =>
  plan.files.length === 0 ? "戻すファイルはありません" : `戻すファイル（${plan.files.length} 個。戻すと +${plan.insertions} −${plan.deletions} 行）`;

/** 確かめの本文（使いみちと、戻すものがあるかで変える） */
export function restoreMessage(mode: FileRestoreMode, plan: FileRestorePlan): string {
  const anything = plan.files.length + plan.changed_elsewhere.length > 0;
  if (mode === "files") return "会話はそのままです。AI が作ったファイルはゴミ箱に入れます。戻したあとで元に戻すことはできません。";
  return anything
    ? "この発言から後ろのやり取りは消えます。この発言のあとの作業で変わったファイルも、この発言を送る前の状態に戻せます。"
    : "この発言から後ろのやり取りは消えます（この発言のあとの作業で変わったファイルで、戻せるものはありません）。";
}
