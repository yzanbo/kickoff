// 完了待ちのダイアログの計算（純粋）: 開いたときの待ち（opened）と、いまの選び（WaitsForm）から、送る差分・候補・選べない理由を出す。
// 開いている間にほか（AI・別のウィンドウ）で付いた相手・外された待ちには触らない（差分に入れず、そうなったことを画面に出す）
import { isClosedState, type TaskState } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { waitPickBlock, waitReasonOf, type TaskWait, type TaskWaitsBody, type WaitEdge } from "@shared/tasks/waits";
import { tasksToPick } from "@/features/tasks/ui/taskChatModel";

/** ダイアログの選び */
export interface WaitsForm {
  /** 外すと決めた、もう付いている待ちの ID */
  removed: readonly number[];
  /** もう付いている待ちの理由の書き直し（待ちの ID → 欄の文。触っていないものは入らない） */
  reasons: Readonly<Record<number, string>>;
  /** 新しく待つ相手の番号（選んだ順） */
  picked: readonly number[];
  /** 新しい相手に書く、共通の理由 */
  reason: string;
}

/** 開いたときの選び（removed = はじめから外しておく待ち。［相手を選び直す］から開いたとき） */
export const initialForm = (removed: readonly number[]): WaitsForm => ({ removed, reasons: {}, picked: [], reason: "" });

/** 入っていれば抜き、なければ後ろに足す */
export const toggled = (list: readonly number[], value: number): number[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** 送る差分（変えていない待ちは入れない。closed = 待つ側が完了・取消なので、外すだけを送る） */
export function waitsBodyOf(opened: readonly TaskWait[], form: WaitsForm, closed: boolean): TaskWaitsBody {
  const remove = opened.filter((w) => form.removed.includes(w.id)).map((w) => w.id);
  if (closed) return { add: [], remove, reasons: [] };
  const reasons = opened.flatMap((w) => {
    const text = form.reasons[w.id];
    const reason = waitReasonOf(text);
    return text === undefined || reason === w.reason || remove.includes(w.id) ? [] : [{ id: w.id, reason }];
  });
  return { add: form.picked.map((number) => ({ number, reason: waitReasonOf(form.reason) })), remove, reasons };
}

/** 変えたものがないか（なければ、送らずに閉じる） */
export const isUnchanged = ({ add, remove, reasons }: TaskWaitsBody): boolean => add.length + remove.length + reasons.length === 0;

/** 一覧のタスクの待ちのつながり（待ち合いを見る。一覧が古くても、保存のときにコアがもう一度見る） */
export const waitEdgesOf = (tasks: readonly TaskSummary[]): WaitEdge[] => tasks.flatMap((t) => t.waits.map((w) => ({ from: t.number, to: w.number })));

/** 候補の 1 行（block = 選べない理由。選べれば null） */
export interface WaitCandidate {
  task: TaskSummary;
  block: string | null;
}

/** 待つ側に、いま付いている待ち（一覧に待つ側がなければ、開いたときのまま） */
export const waitsNowOf = (tasks: readonly TaskSummary[], waiter: number, opened: readonly TaskWait[]): readonly TaskWait[] => tasks.find((t) => t.number === waiter)?.waits ?? opened;

/**
 * 開いたときの待ちを、いまも付いているものと、ほかで外されたもの（gone = もうないと確かめた ID。useLostWaits）に分ける。外して付け直した待ちは ID が違うので、外されたほう。
 * 確かめるまでは付いているものとして扱う（一覧の読み直しが遅れている間に、付いている待ちを外す差分から落とさないため。もうない待ちを外すのは、コアが断らない）
 */
export function openedWaitsOf(opened: readonly TaskWait[], gone: readonly number[]): { kept: TaskWait[]; lost: TaskWait[] } {
  return { kept: opened.filter((w) => !gone.includes(w.id)), lost: opened.filter((w) => gone.includes(w.id)) };
}

/**
 * 選んだ相手から、開いている間に消えたタスク（候補に出ないので、残すと外せないまま保存を断られ続ける）と、
 * ほかで付いた相手（残すと、ほかで書いた理由をここの理由で書き換えてしまう）を抜く
 */
export const withoutGone = (form: WaitsForm, tasks: readonly TaskSummary[], now: readonly TaskWait[]): WaitsForm => {
  const picked = form.picked.filter((number) => tasks.some((t) => t.number === number) && !now.some((w) => w.number === number));
  return picked.length === form.picked.length ? form : { ...form, picked };
};

/**
 * 候補（kept = 上に別に並べた、いまも付いている待ち。その相手はここには出さない。開いたあとに付いた相手は、理由を添えて選べなくする）。
 * 探していなければ完了・取消は出さず、その数を返す。選んだあとで完了・取消になった相手（picked）は、選びを外せるように先頭へ出す
 */
export function waitCandidatesOf(tasks: readonly TaskSummary[], waiter: number, kept: readonly TaskWait[], query: string, picked: readonly number[] = []): { shown: WaitCandidate[]; closedHidden: number } {
  const edges = waitEdgesOf(tasks);
  const now = waitsNowOf(tasks, waiter, kept);
  const blockOf = (task: TaskSummary) => (now.some((w) => w.number === task.number) ? "もう付いています" : waitPickBlock(waiter, task, edges));
  const rest = tasks.filter((t) => !kept.some((w) => w.number === t.number));
  const { shown, closedHidden } = tasksToPick(rest, query);
  const ended = closedHidden > 0 ? rest.filter((t) => isClosedState(t.state) && picked.includes(t.number)) : [];
  return { shown: [...ended, ...shown].map((task) => ({ task, block: blockOf(task) })), closedHidden: closedHidden - ended.length };
}

/** もう付いている相手を外したあと、選び直せない理由（完了・取消・見つからない相手は、いったん外したら付け直せない。選び直せれば null） */
export const repickBlock = (waiter: number, wait: TaskWait, edges: readonly WaitEdge[]): string | null =>
  wait.state === null ? "見つかりません" : waitPickBlock(waiter, { number: wait.number, state: wait.state }, edges);

/** メニューの文（待ちの記録があれば「直す」。完了・取消で記録がなければ、できることがないので出さない = null） */
export function waitsMenuLabel(task: { state: TaskState; waits: readonly TaskWait[] }): string | null {
  if (task.waits.length > 0) return "完了待ちを直す…";
  return isClosedState(task.state) ? null : "完了待ちを付ける…";
}
