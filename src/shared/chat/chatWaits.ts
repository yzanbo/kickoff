// タスクの完了待ちのうち、チャットに添えるタスク（ChatTask）で運ぶ形と、チャット名の横の印に要る関数。パソコンとスマホで同じ文を出す。
// チャットの取り決めはタスクの取り決めを読めないので、印に要る分だけをここに置く（ほかの決まりは @shared/tasks/waits。決まりの本文は docs/task-waits.md）
import { formatTaskNumber, isClosedState, TASK_STATE_LABELS, taskTitle, type TaskState } from "./chatTask";

/** 待っている相手（相手の行が見つからなければ、name と state はどちらも null） */
export interface ChatTaskWait {
  number: number;
  name: string | null;
  state: TaskState | null;
  /** 待つ理由（書いていなければ null） */
  reason: string | null;
}

/** 待ちを持つタスク（waits は、待ちを知らない本体からは届かない） */
interface WaitingTask<W extends ChatTaskWait> {
  state: TaskState;
  waits?: readonly W[];
}

/**
 * まだ済んでいない相手（印と件数に数えるもの。番号の順）。取消・見つからない相手も、選び直すまでは待ちのままなので入る。
 * 待つ側が完了・取消なら、進める作業がないので空
 */
export const openWaitsOf = <W extends ChatTaskWait>(task: WaitingTask<W>): W[] =>
  isClosedState(task.state) ? [] : (task.waits ?? []).filter((w) => w.state !== "done").sort((a, b) => a.number - b.number);

/** 番号の並びに文をつなぐ（2 つまでは「0126・0143 の…」。3 つ以上は、狭い所でも読めるよう「0126 ほか 2 件の…」。数字の後ろにだけ空白を入れる） */
export const waitNumbersText = (waits: readonly Pick<ChatTaskWait, "number">[], rest: string): string => {
  const numbers = waits.map((w) => formatTaskNumber(w.number));
  return numbers.length > 2 ? `${numbers[0]} ほか ${numbers.length - 1} 件${rest}` : `${numbers.join("・")} ${rest}`;
};

/** 完了待ちの印の文（「0126・0143 の完了待ち」。相手がなければ空） */
export const waitsLabel = (waits: readonly Pick<ChatTaskWait, "number">[]): string => (waits.length === 0 ? "" : waitNumbersText(waits, "の完了待ち"));

/** 印に乗せた説明で、理由を省く長さ（およそ 2 行。全文は 1 件の画面で読む） */
const TIP_REASON_MAX = 60;

/** 相手 1 つの説明（「0126 名前（実装中）」。新しい本体が送った知らない状態は書かない = 番号と名前だけ） */
export const waitText = ({ number, name, state }: ChatTaskWait): string => {
  if (name === null) return `${formatTaskNumber(number)}（見つかりません）`;
  const label = state !== null && Object.hasOwn(TASK_STATE_LABELS, state) ? `（${TASK_STATE_LABELS[state]}）` : "";
  return `${taskTitle({ number, name })}${label}`;
};

/** 印に乗せた説明（相手ごとに 1 行。理由があれば次の行に添える） */
export const waitsTip = (waits: readonly ChatTaskWait[]): string =>
  waits
    .flatMap((w) => [waitText(w), ...(w.reason === null ? [] : [`　${w.reason.length > TIP_REASON_MAX ? `${w.reason.slice(0, TIP_REASON_MAX - 1)}…` : w.reason}`])])
    .join("\n");
