// フォルダの引っ越しの知らせの文（純粋な計算）
import type { FolderMoveStatus, FolderMoveUnit } from "@shared/folderMove/types";

interface FolderMoveLine {
  text: string;
  /** 見つからないフォルダのある単位（［フォルダがないまま済ませる］を添える。なければ null） */
  absent: FolderMoveUnit | null;
}

interface FolderMoveNoticeText {
  title: string;
  lines: FolderMoveLine[];
  /** もう一度試せるか（開発版で動かさないだけなら、試しても変わらない） */
  retry: boolean;
}

/** 名前を並べる数。残りは「ほか N 件」にする */
const NAMES_MAX = 5;

const namesOf = (names: readonly string[]): string => names.slice(0, NAMES_MAX).join("・") + (names.length > NAMES_MAX ? ` ほか ${names.length - NAMES_MAX} 件` : "");

const line = (text: string): FolderMoveLine => ({ text, absent: null });

const HELD = "済むまで、タスク・タスク候補・新しい会議の録音は使えません。ノートとふつうのチャットは使えます。";

/** 知らせることがなければ null */
export function noticeTextOf({ finished, waiting, failed }: FolderMoveStatus): FolderMoveNoticeText | null {
  const pending = waiting.filter((u) => u.state === "pending");
  const outside = waiting.filter((u) => u.state === "outside");
  const retry = failed !== null || pending.length > 0;
  if (!retry && outside.length === 0 && finished === null) return null;
  const lines: FolderMoveLine[] = [];
  if (failed !== null) lines.push(line(failed));
  lines.push(...pending.map((u) => ({ text: `${u.name}: ${u.reason ?? ""}`, absent: u.missing.length > 0 ? u : null })));
  if (outside.length > 0) lines.push(line(`開発版では動かさないもの（製品版と同じノートのフォルダ）: ${namesOf(outside.map((u) => u.name))}`));
  if (retry || outside.length > 0) lines.push(line(HELD));
  if (finished) lines.push(line(`新しい名前にしたノートのフォルダ: ${namesOf(finished.names)}`));
  if (finished && finished.conflicts.length > 0) lines.push(line(`同じ名前があったので、元の名前のまま残したもの: ${namesOf(finished.conflicts)}`));
  const title = retry ? "フォルダの引っ越しが済んでいません" : finished ? "Kickoff が作るフォルダを、新しい名前に引っ越しました" : "引っ越していないフォルダがあります";
  return { title, lines, retry };
}

/** ［フォルダがないまま済ませる］を押したときの確かめの文 */
export const absentConfirmOf = (unit: FolderMoveUnit) => ({
  title: "フォルダがないまま済ませますか？",
  message: `「${unit.name}」の「${unit.missing.join("」「")}」のフォルダが見つかりません。ディスクが外れているだけなら、つなぎ直してから［もう一度］を押してください。ないまま済ませると、次に Kickoff を起動したときから、新しいフォルダで使い始めます。`,
  confirmLabel: "ないまま済ませる",
});
