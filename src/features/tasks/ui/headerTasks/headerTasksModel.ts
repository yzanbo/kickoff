// 見出しのタスクの一覧の計算: 中身（読み込み中・空・まとまり）と失敗の知らせ・↑↓ でたどる順・ピントを置くかと行き先・行を押したあとの扱い
import type { TaskPhase } from "@shared/chat/chatTask";
import type { TaskBoard, TaskSummary } from "@shared/tasks/types";
import type { StoreState } from "@/foundation/ui/store/storeTypes";
import { boardView, phaseOpenByDefault, phaseTaskCount } from "@/features/tasks/ui/boardModel";

/** 大グループのまとまり（状態の小見出しは出さない。行の状態のバッジで分かる） */
export interface HeaderTaskGroup {
  phase: TaskPhase;
  /** 見出しの件数（畳んでいても全部の数） */
  count: number;
  /** 見出しを押して開く・畳むか（はじめ畳む大グループ = 完了・取消だけ） */
  foldable: boolean;
  open: boolean;
  /** 描く行（畳んでいる間は空） */
  tasks: readonly TaskSummary[];
}

export type HeaderTasksBody =
  | { kind: "loading" }
  /** 1 度も読めていない（失敗の知らせだけを出す） */
  | { kind: "none" }
  | { kind: "empty" }
  | { kind: "list"; groups: readonly HeaderTaskGroup[] };

export interface HeaderTasksView {
  body: HeaderTasksBody;
  /** 読み込みの失敗（前に読めた一覧があれば、それを残して上に出す）。retrying は取り直している最中（その間も「もう一度」を残す） */
  notice: { message: string; retrying: boolean } | null;
  /** ↑↓ でたどる順（描く順と同じ。taskNavKey・phaseNavKey） */
  navKeys: readonly string[];
}

/** 行と、押せる見出しの印（要素の data-nav-key） */
export const taskNavKey = (number: number): string => `task:${number}`;
export const phaseNavKey = (phase: TaskPhase): string => `phase:${phase}`;

/** まとまりの中の並びは店の一覧の順のまま（コアも withTask も compareTasks の順にそろえているので、ここで並べ直さない） */
function groupsOf(board: TaskBoard, opened: ReadonlySet<TaskPhase>): HeaderTaskGroup[] {
  return boardView(board, null).phases.map((group) => {
    const foldable = !phaseOpenByDefault(group.phase);
    const open = !foldable || opened.has(group.phase);
    return { phase: group.phase, count: phaseTaskCount(group), foldable, open, tasks: open ? group.states.flatMap((s) => s.tasks) : [] };
  });
}

const keysOf = (group: HeaderTaskGroup): string[] => [...(group.foldable ? [phaseNavKey(group.phase)] : []), ...group.tasks.map((t) => taskNavKey(t.number))];

/** opened は、押して開いた大グループ（はじめ畳むもののうち） */
export function headerTasksView(board: Pick<StoreState<TaskBoard>, "data" | "error" | "loading">, opened: ReadonlySet<TaskPhase>): HeaderTasksView {
  const notice = board.error === undefined ? null : { message: board.error, retrying: board.loading };
  if (board.data === undefined) return { body: { kind: notice ? "none" : "loading" }, notice, navKeys: [] };
  const groups = groupsOf(board.data, opened);
  if (groups.length === 0) return { body: { kind: "empty" }, notice, navKeys: [] };
  return { body: { kind: "list", groups }, notice, navKeys: groups.flatMap(keysOf) };
}

/** いまのピントの場所（holder = 項目がない間の置き場（一覧の入れ物・ポップオーバーの枠・開いたボタン）・lost = どこにもない・elsewhere = 一覧の項目やほかの所） */
export type FocusSpot = "holder" | "lost" | "elsewhere";

/**
 * 描いたあとにピントを置くか: first = 先頭の項目（なければ入れ物）・restore = 失われた所の近く（focusKeyAfter）・null = 触らない。
 * opened は開いたときに 1 度置いたか、arrived は項目を 1 度でも描いたか（初めて届いたときの 1 回だけ、置き場から先頭へ移す）
 */
export function focusMoveOf(now: { opened: boolean; arrived: boolean; hasItems: boolean; spot: FocusSpot }): "first" | "restore" | null {
  if (!now.opened) return "first";
  if (!now.arrived && now.hasItems && now.spot === "holder") return "first";
  return now.spot === "lost" ? "restore" : null;
}

/**
 * 行を押したあとの扱い（place は一緒に開くチャットの開く場所。チャットがなければ null）:
 * - focus: ピントの行き先は 1 つだけ。composer = チャットの入力欄・task = タスクの画面（流れの中のカードには入力欄がなく、別ウィンドウの入力欄はここから触れない）
 * - unmaximize: 最大表示のパネルを解くか（チャットがいまのウィンドウに開くときだけ）
 */
export function rowOpenPlan(place: "tab" | "inline" | "side" | "window" | null): { focus: "composer" | "task"; unmaximize: boolean } {
  return { focus: place === "tab" || place === "side" ? "composer" : "task", unmaximize: place !== null && place !== "window" };
}

/**
 * ピントが失われたときの行き先（直前にピントのあった last・更新の前と後の navKeys から）: 残っていれば同じ項目（別のまとまりへ移った行も）、
 * 消えていれば前の並びで後ろにあったうち残っている最初のもの、なければ前にあったいちばん近いもの。分からなければ先頭、項目がなければ null
 */
export function focusKeyAfter(prev: readonly string[], next: readonly string[], last: string | null): string | null {
  if (last !== null && next.includes(last)) return last;
  const at = last === null ? -1 : prev.indexOf(last);
  const near = at < 0 ? [] : [...prev.slice(at + 1), ...prev.slice(0, at).reverse()];
  return near.find((key) => next.includes(key)) ?? next[0] ?? null;
}
