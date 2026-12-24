// 一覧のタブに出す印の計算（純粋な関数。テストは taskTabsModel.test.ts）: 見ていないタブの中に、見てほしいものがあることを知らせる
import type { ListTab } from "@/features/tasks/ui/storedListTab";

/** 印の種類（chat = いま見えているチャットのタスクがある・pending = 取り込み待ちがある・proposals = 候補に AI の確かめがある） */
export type ListTabMarkKind = "chat" | "pending" | "proposals";
export interface ListTabMark {
  kind: ListTabMarkKind;
  /** 乗せた文・読み上げ */
  text: string;
}

interface ListTabFacts {
  /** いま見ているタブ（中身が見えているので、印を出さない） */
  tab: ListTab;
  /** 画面だけの別ウィンドウ（チャットに合わせて動かさないので、チャットの印を出さない） */
  windowed: boolean;
  /** 一覧にあるタスクの番号と、いま見えているチャットのタスクの番号 */
  taskNumbers: readonly number[];
  highlighted: ReadonlySet<number>;
  /** 取り込み待ちのフォルダの数・候補の押されていない確かめの数 */
  pending: number;
  proposals: number;
}

/** タブごとの印（見ているタブは空） */
export function listTabMarksOf({ tab, windowed, taskNumbers, highlighted, pending, proposals }: ListTabFacts): Record<ListTab, ListTabMark[]> {
  if (tab === "tasks") return { tasks: [], candidates: proposals > 0 ? [{ kind: "proposals", text: `AI の確かめが ${proposals} 件あります（押すまで待っています）` }] : [] };
  const marks: ListTabMark[] = [];
  if (pending > 0) marks.push({ kind: "pending", text: `取り込み待ちのフォルダが ${pending} 件あります` });
  if (!windowed && taskNumbers.some((n) => highlighted.has(n))) marks.push({ kind: "chat", text: "いま見えているチャットのタスクがあります" });
  return { tasks: marks, candidates: [] };
}
