// 作業場所を移す予約の行に出す文とボタン（純粋。Mac の画面とスマホで共通）
import type { QueueState, QueueWaitReason } from "./chatLive";
import { isUnplaced, reservedRowOf, type ReservedRow } from "./reservation";

/** 予約を進める操作: 移って始める / やり直す / 移り終えた予約の文を送る（どれも reservation/start） */
export type ReservationStart = "start" | "retry" | "send";

export interface ReservationView {
  text: string;
  /** Kickoff が用意・片付けをしている（回る印を出す） */
  working: boolean;
  /** 失敗した・送れなかった理由 */
  error: string | null;
  /** 進めるボタン（出さないなら null。別の指示が作業中の間は blocked で、押せない） */
  start: { kind: ReservationStart; label: string; blocked: boolean } | null;
  /** やめるボタンの名前（もう取りやめている途中なら null） */
  cancel: string | null;
  /** 作りかけを片付けずに外すボタンの名前（［やめる］で片付けられなかったときだけ） */
  leave: string | null;
}

export interface ReservationContext {
  queue: Pick<QueueState, "waiting">;
  /** 予約より前に並んでいる指示の数 */
  ahead: number;
  /** 別の指示が作業中（予約の用意をしているだけの間は含めない） */
  working: boolean;
}

/**
 * 用意している間と、新しいチャットが初めの作業場所へ移り終えるまでに送ったものは、送り方に関係なく予約の後ろに並ぶ。そのときの入力欄の案内（「〇〇が終わったら」までの文）。
 * blocked = 予約が人の答えを待っているので、自動では送られない
 */
export function movingSendWait(queue: Pick<QueueState, "messages" | "paused">): { text: string; blocked: boolean } | null {
  const move = reservedRowOf(queue.messages)?.move;
  if (!move || (move.stage !== "making" && move.stage !== "made" && !isUnplaced(queue.messages))) return null;
  return { text: "作業場所の用意が終わったら", blocked: queue.paused || move.wait !== null };
}

/** 別の指示が作業中の間、進めるボタンを押せない理由 */
export const RESERVATION_BUSY_NOTE = "作業中です。いまの作業が終わると押せます";

/** 送信待ちの頭が待っている理由の文（作業中・予約そのものの理由は、呼ぶ側で書く） */
const HELD_TEXTS: Record<Exclude<QueueWaitReason, "busy" | "reservation">, string> = {
  paused: "送信待ちが止まっています",
  recovery: "前の作業が止まったので、送信待ちも止まっています",
  handoff: "AI の引き継ぎを確かめるまで待っています",
  editing: "前の指示の書き直しが終わるまで待っています",
  hold: "起動したときの確かめに答えるまで待っています",
  trust: "信頼の確認に答えるまで待っています",
  workplace: "作業場所の片付けが終わるまで待っています",
  note: "ノートの準備が終わるまで待っています",
};

const START_LABELS: Record<ReservationStart, string> = { start: "移って始める", retry: "やり直す", send: "送る" };

/** 用意している間の文 */
function makingText({ move }: ReservedRow): string {
  const { to, stage } = move;
  if (stage === "made" || to.kind === "main") return `${to.label}へ移っています…`;
  return to.kind === "new" && to.base?.kind !== "checkout" ? `${to.label}を作っています…` : `${to.label}を用意しています…`;
}

export function reservationViewOf(row: ReservedRow, { queue, ahead, working }: ReservationContext): ReservationView {
  const { move } = row;
  const { wait, stage } = move;
  const place = move.to.label;
  const start = (kind: ReservationStart) => ({ start: { kind, label: kind === "start" && move.move_only ? "いま移る" : START_LABELS[kind], blocked: working } });
  const view = (text: string, rest: Partial<ReservationView> = {}): ReservationView => ({ text, working: false, error: move.error, start: null, cancel: "やめる", leave: null, ...rest });

  if (wait === "cancelling") return view("取りやめています…", { working: true, error: null, cancel: null });
  if (stage === "moved") {
    const cancel = "送らずに外す";
    if (wait === "unsent") return view(`${place}へ移りましたが、まだ送っていません`, { cancel, ...start("send") });
    return view(queue.waiting === "trust" ? `${place}へ移りました。信頼の確認に答えると送ります` : `${place}へ移りました。まもなく送ります`, { cancel });
  }
  if (move.cleanup_failed && wait !== null) return view(`${place}へ移る予約の作りかけを、片付けられませんでした`, { ...start("retry"), leave: "片付けずに外す" });
  if (wait === "failed") return view(`${place}へ移れませんでした`, start("retry"));
  // 作りかけが残っていれば、片付けてから作り直す
  if (wait === "restarted") return view(`アプリを起動し直したので、${place}へ移る予約を止めています`, start(stage === "waiting" ? "start" : "retry"));
  if (wait === "stopped") return view(`前の作業が途中で止まったので、${place}へ移らずに待っています`, start("start"));
  if (stage !== "waiting") return view(makingText(row), { working: true });
  const { waiting } = queue;
  if (!working && waiting !== null && waiting !== "busy" && waiting !== "reservation") {
    // 引き継ぎに失敗したまま移ると、頼む文に引き継ぎを添えられないので、進めるボタンを出さない
    return view(`${HELD_TEXTS[waiting]}（${place}へ移る予約）`, waiting === "handoff" ? {} : start("start"));
  }
  // 作業していないのに待つ理由がないのは、動くきっかけがなくなったとき（前の指示を消した・送る準備の間に止めたなど）
  if (!working && waiting === null) return view(`${place}へ移る予約が止まっています`, start("start"));
  return view(ahead > 0 ? `前の ${ahead} 件が済んだら、${place}へ移ります` : `作業が終わったら、${place}へ移ります`);
}

/**
 * 人が何もしなくても、予約が進んで頼む文を送るところまで行くか（送信待ちが止まっている・確かめの答えを待っているなら false）。
 * row が列にないのは、もう送っているところ
 */
export function reservationProceeds(row: ReservedRow, queue: Pick<QueueState, "messages" | "paused" | "stops" | "waiting">): boolean {
  const at = queue.messages.findIndex((m) => m.id === row.id);
  if (at < 0) return true;
  const { wait, stage } = row.move;
  if (wait !== null) return false;
  if (stage === "making" || stage === "made") return true;
  // 移り終えた予約は、すぐ送るところ。順番を待つ予約は、作業中でないのに待つ理由がなければ、動くきっかけがない
  if (stage === "moved" && queue.waiting === null) return true;
  if (queue.paused || queue.stops.some((k) => k <= at)) return false;
  return queue.waiting === "busy" || queue.waiting === "reservation";
}

/** 予約を先に動かすと、予約より前の指示が移った先で動くことを確かめる文（前に指示がなければ null） */
export const overtakeNote = (ahead: number): string | null => (ahead > 0 ? `前の ${ahead} 件は、移った先で動きます` : null);
