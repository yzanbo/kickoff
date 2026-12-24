// タスクの画面で、いま何を見せるかの計算（純粋な関数）。開いている 1 件・見ているタブ・検索の文の 3 つから決める
import type { ListTab } from "./storedListTab";

/** 見せているもの（detail = 1 件の画面・search = 検索の結果・tasks / candidates = そのタブの一覧） */
export type TaskScreen = "detail" | "search" | ListTab;

export interface TaskScreenState {
  /** 開いている 1 件の番号（0 = なし。候補を見ている間も、戻り先として残る） */
  open: number;
  tab: ListTab;
  /** 検索の文 */
  query: string;
}

/** いま見せるもの。1 件が開いていてタブが「タスク」なら、検索の文が残っていても 1 件（検索の結果から開いたとき） */
export function screenOf({ open, tab, query }: TaskScreenState): TaskScreen {
  if (open > 0 && tab === "tasks") return "detail";
  return query.trim() === "" ? tab : "search";
}

/** タブを押したあと。1 件を見ているときの「タスク」は一覧へ戻る。ほかは開いている 1 件を残すので、候補から「タスク」を押すと見ていた 1 件に戻る */
export function pressTab(now: TaskScreenState, key: ListTab): TaskScreenState {
  const toList = key === "tasks" && screenOf(now) === "detail";
  return { open: toList ? 0 : now.open, tab: key, query: "" };
}
