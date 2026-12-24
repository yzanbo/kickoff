// タスクの完了待ち（「このタスクは、あのタスクが完了してから進める」の印）の型と、コア・画面・AI の文で同じに使う決まりと文。
// 状態の流れには足さない。相手が「まだ・完了・取消・見つからない」のどれかは保存せず、読むたびに相手の行から決める（docs/task-waits.md）
import { formatTaskNumber, isClosedState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { openWaitsOf, waitNumbersText, waitsLabel, type ChatTaskWait } from "@shared/chat/chatWaits";
import type { TaskMoveVia } from "./types";

/** タスクの待ち（待つ側にぶら下がる。相手が完了しても消さない = 相手が作業に戻ったら、完了待ちに戻すため） */
export interface TaskWait extends ChatTaskWait {
  id: number;
  created_at: string;
}

/** 待つ理由の長さの上限（印に添える短い文。受けるところで断り、表の CHECK にはしない） */
export const TASK_WAIT_REASON_MAX = 200;

/** 新しく待つ相手と理由 */
export interface NewTaskWait {
  number: number;
  reason: string | null;
}

/**
 * 待ちの保存（差分だけを送る。全体を置き換えると、もう完了した相手があるだけで断られ、開いている間に AI が付けた相手も消えるため）。
 * remove と reasons の id は待ちの ID（相手の番号で外すと、付け直した待ちを古い画面から外してしまう）
 */
export interface TaskWaitsBody {
  add: NewTaskWait[];
  remove: number[];
  reasons: { id: number; reason: string | null }[];
}

/** 理由の形をそろえる（前後の空白を除き、空なら「なし」） */
export const waitReasonOf = (reason: string | null | undefined): string | null => reason?.trim() || null;

/** 実装を始める前の状態（仕様作成〜実装待ち）か。待ちの意味（実装を始めるのを待つか、main に入れるのを待つか）と、始める前の確かめはここで分ける */
export const isBeforeImpl = (state: TaskState): boolean => TASK_STATES.indexOf(state) <= TASK_STATES.indexOf("impl_waiting");

/** 実装を新しく始める移しか（続き・ステップを書き終えて進む・元に戻すは、始めるときに済んだ話なので含めない） */
export const startsImpl = (from: TaskState, to: TaskState, via?: TaskMoveVia): boolean => isBeforeImpl(from) && (to === "impl_step_writing" || to === "implementing") && via !== "undo";

/** まだ済んでいない相手を、これから完了しうるもの・取消・見つからないに分ける（取消と見つからないは、待っていても完了が来ない） */
function splitOpen<W extends ChatTaskWait>(waits: readonly W[]) {
  return {
    pending: waits.filter((w) => w.state !== null && w.state !== "cancelled"),
    cancelled: waits.filter((w) => w.state === "cancelled"),
    missing: waits.filter((w) => w.state === null),
  };
}

/** 来ない完了を待つようには読めない文（「待っていた 0126 は取消になりました。」。取消と見つからないの両方があれば並べる） */
function goneText({ cancelled, missing }: Pick<ReturnType<typeof splitOpen>, "cancelled" | "missing">): string {
  const parts = [
    cancelled.length > 0 ? waitNumbersText(cancelled, "は取消になりました。") : "",
    missing.length > 0 ? waitNumbersText(missing, "は見つかりません。") : "",
  ];
  return `待っていた ${parts.filter(Boolean).join("")}`;
}

/** 「次にやること」の枠の、相手の並びの上の文（待ちがない・待つ側が完了か取消なら null = 並びも出さない） */
export function waitsHeading(state: TaskState, waits: readonly ChatTaskWait[]): string | null {
  if (waits.length === 0 || isClosedState(state)) return null;
  const { pending, cancelled, missing } = splitOpen(openWaitsOf({ state, waits }));
  if (pending.length > 0) return isBeforeImpl(state) ? "実装は、次のタスクの完了を待っています。" : "main に入れるのは、次のタスクの完了のあとです。";
  if (cancelled.length + missing.length === 0) return "待っていたタスクは、すべて完了しました。";
  const what = cancelled.length === 0 ? "見つかりません" : missing.length === 0 ? "取消になりました" : "取消になったか、見つかりません";
  return `待っていたタスクが${what}。待つのをやめるか、相手を選び直してください。`;
}

/** 実装を新しく始める前の確かめの文（open = openWaitsOf。相手がなければ null = 聞かない。place = ［実行する］のボタンか、AI が聞くチャット） */
export function startWaitsQuestion(open: readonly ChatTaskWait[], place: "button" | "chat" = "button"): string | null {
  if (open.length === 0) return null;
  const parts = splitOpen(open);
  return parts.pending.length > 0 ? waitNumbersText(parts.pending, place === "chat" ? "の完了待ちです。始めますか？" : "がまだ完了していません。始めますか？") : `${goneText(parts)}始めますか？`;
}

/** ［完了にする］の前の確かめの文（open = openWaitsOf。相手がなければ null = 聞かない） */
export function doneWaitsQuestion(open: readonly ChatTaskWait[]): string | null {
  if (open.length === 0) return null;
  const parts = splitOpen(open);
  return parts.pending.length > 0 ? "待っているタスクがまだ完了していません。完了にしますか？" : `${goneText(parts)}完了にしますか？`;
}

/** 一覧の行と AI の一覧に並べる文（取消・見つからない相手は、選び直しが要るので分けて出す。チャット名の横の印では分けない） */
export function rowWaitTexts(open: readonly ChatTaskWait[]): string[] {
  const { pending, cancelled, missing } = splitOpen(open);
  return [
    cancelled.length > 0 ? waitNumbersText(cancelled, "は取消になりました") : "",
    missing.length > 0 ? waitNumbersText(missing, "は見つかりません") : "",
    waitsLabel(pending),
  ].filter(Boolean);
}

/** 一覧に残す、待ちが終わった印（そのタスクを自分で開くまで出す） */
export const WAITS_ENDED_LABEL = "✓ 待ちが終わりました";

/** 完了にして終わった、ほかのタスクの待ちの知らせ（1 つの完了で複数終わったら、1 つの文にまとめる） */
export const endedWaitsText = (ended: readonly { number: number }[]): string => {
  const [first, ...rest] = ended.map((t) => formatTaskNumber(t.number));
  return `${first ?? ""}${rest.length > 0 ? ` ほか ${rest.length} 件` : " "}の完了待ちが終わりました`;
};

/** 待ちのつながり（from が to の完了を待つ。どちらもタスクの番号） */
export interface WaitEdge {
  from: number;
  to: number;
}

/**
 * waiter に target を待たせると待ち合いになるなら、target から waiter までの道（番号の並び。両端も入る）。ならなければ null。
 * もう終わった待ちの記録も数える（相手が作業に戻ると、また待ちになるため）
 */
export function waitLoopOf(edges: readonly WaitEdge[], waiter: number, target: number): number[] | null {
  const nexts = new Map<number, number[]>();
  for (const { from, to } of edges) {
    const list = nexts.get(from);
    if (list) list.push(to);
    else nexts.set(from, [to]);
  }
  const cameFrom = new Map<number, number | null>([[target, null]]);
  // 読みながら後ろへ足す（幅優先なので、見つかる道はいちばん短い = 外せばよい記録を少なく見せられる）
  const queue = [target];
  for (const at of queue) {
    if (at === waiter) {
      const path: number[] = [];
      for (let n: number | null = at; n !== null; n = cameFrom.get(n) ?? null) path.unshift(n);
      return path;
    }
    for (const next of nexts.get(at) ?? []) {
      if (cameFrom.has(next)) continue;
      cameFrom.set(next, at);
      queue.push(next);
    }
  }
  return null;
}

/** 待ち合いになる道の文（外せばよい記録が分かるように、番号を並べる） */
const loopText = (path: readonly number[]): string => {
  const names = path.map(formatTaskNumber);
  return path.length === 2 ? `${names[0]} が ${names[1]} を待つ記録が残っています` : `${names.join(" → ")} の順に待つ記録が残っています`;
};

/** 待つ相手に選べない理由（選べれば null）。ダイアログの候補・コアの検査・AI への断りで同じ。もう付いている相手には当てない（完了した相手も残せるように） */
export function waitPickBlock(waiter: number, target: { number: number; state: TaskState }, edges: readonly WaitEdge[]): string | null {
  if (target.number === waiter) return "自分自身は待てません";
  if (target.state === "done") return "もう完了しています";
  if (target.state === "cancelled") return "取消になっています";
  const loop = waitLoopOf(edges, waiter, target.number);
  return loop === null ? null : loopText(loop);
}
