// タブに出す印の計算（純粋な関数。テストは taskTabsModel.test.ts）: 見えていないタブの中に、見てほしいものがあることを知らせる
import type { ListTab } from "@/features/tasks/ui/storedListTab";
import type { TaskScreen } from "@/features/tasks/ui/taskScreenModel";

/** 印の種類（chat = いま見えているチャットのタスクがある・pending = 取り込み待ちがある・proposals = 候補に AI の確かめがある） */
export type ListTabMarkKind = "chat" | "pending" | "proposals";
export interface ListTabMark {
  kind: ListTabMarkKind;
  /** 乗せた文・読み上げ */
  text: string;
}

interface ListTabFacts {
  /** 見せているもの（中身が見えているタブには、印を出さない） */
  screen: TaskScreen;
  /** 開いている 1 件の番号（0 = なし。候補を見ている間は、「タスク」を押すと戻る先） */
  open: number;
  /** 画面だけの別ウィンドウ（チャットに合わせて動かさないので、チャットの印を出さない） */
  windowed: boolean;
  /** 一覧にあるタスクの番号と、いま見えているチャットのタスクの番号 */
  taskNumbers: readonly number[];
  highlighted: ReadonlySet<number>;
  /** 取り込み待ちのフォルダの数・候補の押されていない確かめの数 */
  pending: number;
  proposals: number;
}

/**
 * タブごとの印。1 件の画面では一覧が見えていないので、「タスク」にも取り込み待ちを出す（チャットの印は、1 件の画面がチャットに合わせて切り替わるので出さない）。
 * 候補を見ている間のチャットの印は、「タスク」を押すとそのタスクに着くときだけ出す（戻る 1 件があれば、それが見えているチャットのタスクのとき）。
 * 検索の間は両方の結果が見えているので出さない
 */
export function listTabMarksOf({ screen, open, windowed, taskNumbers, highlighted, pending, proposals }: ListTabFacts): Record<ListTab, ListTabMark[]> {
  const tasks: ListTabMark[] = [];
  const candidates: ListTabMark[] = [];
  if (pending > 0 && (screen === "detail" || screen === "candidates")) tasks.push({ kind: "pending", text: `取り込み待ちのフォルダが ${pending} 件あります` });
  const reachable = open > 0 ? highlighted.has(open) : taskNumbers.some((n) => highlighted.has(n));
  if (screen === "candidates" && !windowed && reachable) tasks.push({ kind: "chat", text: "いま見えているチャットのタスクがあります" });
  if (proposals > 0 && (screen === "detail" || screen === "tasks")) candidates.push({ kind: "proposals", text: `AI の確かめが ${proposals} 件あります（押すまで待っています）` });
  return { tasks, candidates };
}
