// タスク関連ウィンドウの計算（純粋な関数）: ウィンドウの名前と、一覧の参考資料の行の開き方
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { RefOpen } from "@/features/tasks/ui/refModel";

/** ウィンドウの名前（macOS の見出しと、ウィンドウの中の見出しで同じ。タスクの名前が分からない間は番号だけ） */
export const relatedTitle = (number: number, name: string | null): string => `タスク ${formatTaskNumber(number)} の関連${name === null ? "" : ` — ${name}`}`;

/** 参考資料の行の開き方（tab = このウィンドウのタブ / main = Kickoff の本体 / none = 見つからない・読めないので押せない） */
export type RefRowPlace = "tab" | "main" | "none";

/** 参考資料 1 行の開き方（target は refOpenOf、missing は refLabelOf。チャットとタスクは、画面が本体にしかない） */
export function refRowPlace(target: RefOpen | null, missing: boolean): RefRowPlace {
  if (target === null || missing) return "none";
  return target.kind === "chat" || target.kind === "task" ? "main" : "tab";
}
