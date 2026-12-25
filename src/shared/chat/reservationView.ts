// 作業場所を移す予約の行に出す文とボタン（純粋。Mac の画面とスマホで共通）
import type { QueueState, QueueWaitReason } from "./chatLive";
import { heldAfter, type QueueHold } from "./queueHold";
import { isMakingMove, isUnplaced, reservedRowOf, skipsHold, type ReservedRow } from "./reservation";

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
  /** 止めている様子（paused など）は、起動したときの確かめの一覧では省く（あの一覧の予約はいつも答えを待っている = wait が restarted で、見ないため） */
  queue: Pick<QueueState, "waiting" | "handoff_held" | "workplace_held" | "reserved_follows"> & Partial<Pick<QueueState, "paused" | "paused_until_end" | "stops" | "restart_held">>;
  /** 予約より前に並んでいる指示の数 */
  ahead: number;
  /** 別の指示が作業中（予約の用意をしているだけの間は含めない） */
  working: boolean;
}

/**
 * 用意している間と、新しいチャットが初めの作業場所へ移り終えるまでに送ったものは、送り方に関係なく予約の後ろに並ぶ。そのときの入力欄の案内（「〇〇が終わったら」までの文）。
 * いまあるチャットの予約が人の答えを待っていれば null（ふつうに送れて、いまの場所ですぐ動く）。blocked = 予約が人の答えを待っているので、自動では送られない
 */
export function movingSendWait(queue: Pick<QueueState, "messages"> & Parameters<typeof heldAfter>[0]): { text: string; blocked: boolean } | null {
  const move = reservedRowOf(queue.messages)?.move;
  if (!move || (!isMakingMove(move) && !isUnplaced(queue.messages))) return null;
  return { text: "作業場所の用意が終わったら", blocked: move.wait !== null || heldAfter(queue, queue.messages.length) !== null };
}

/** 別の指示が作業中の間、進めるボタンを押せない理由 */
export const RESERVATION_BUSY_NOTE = "作業中です。いまの作業が終わると押せます";

/** ［片付けずに外す］で起きること */
export const RESERVATION_LEAVE_NOTE = "残っているかもしれないワークツリーと変更の場所を、会話に残します";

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

/** 作業中の、いまの作業が終わっても進まない理由の文 */
const HOLD_TEXTS: Record<QueueHold, string> = {
  paused: "送信待ちを止めてあるので、作業が終わっても移りません",
  hold: "起動したときの確かめに答えるまで、作業が終わっても移りません",
};

const START_LABELS: Record<ReservationStart, string> = { start: "移って始める", retry: "やり直す", send: "送る" };

/** 用意している間の文 */
function makingText({ move }: ReservedRow): string {
  const { to, stage } = move;
  if (stage === "made" || to.kind === "main") return `${to.label}へ移っています…`;
  return to.kind === "new" && to.base?.kind !== "checkout" ? `${to.label}を作っています…` : `${to.label}を用意しています…`;
}

/** 行の文とボタン。AI の引き継ぎの用意ができるまでと、作業場所の片付け中は、どの理由で待っていても進められない（コアの startOf も断る）ので、進めるボタンを出さない */
export function reservationViewOf(row: ReservedRow, context: ReservationContext): ReservationView {
  const view = viewOf(row, context);
  const { handoff_held, workplace_held, waiting } = context.queue;
  if (view.start === null || (!handoff_held && !workplace_held)) return view;
  const [reason, until] = handoff_held ? ["handoff", "AI の引き継ぎを確かめる"] : ["workplace", "作業場所の片付けが終わる"];
  return { ...view, start: null, text: waiting === reason ? view.text : `${view.text}。${until}と、進められます` };
}

function viewOf(row: ReservedRow, { queue, ahead, working }: ReservationContext): ReservationView {
  const { move } = row;
  const { wait, stage } = move;
  const place = move.to.label;
  const { waiting } = queue;
  /** ほかの理由で待っている（作業中・予約そのものの理由は、別に書く） */
  const held = !working && waiting !== null && waiting !== "busy" && waiting !== "reservation" ? HELD_TEXTS[waiting] : null;
  const start = (kind: ReservationStart) => ({ start: { kind, label: kind === "start" && move.move_only ? "いま移る" : START_LABELS[kind], blocked: working } });
  const view = (text: string, rest: Partial<ReservationView> = {}): ReservationView => ({ text, working: false, error: move.error, start: null, cancel: "やめる", leave: null, ...rest });

  if (wait === "cancelling") return view("取りやめています…", { working: true, error: null, cancel: null });
  if (stage === "moved") {
    const cancel = "送らずに外す";
    if (wait === "unsent") return view(`${place}へ移りましたが、まだ送っていません`, { cancel, ...start("send") });
    if (waiting === "trust") return view(`${place}へ移りました。信頼の確認に答えると送ります`, { cancel });
    if (held !== null) return view(`${place}へ移りました。${held}`, { cancel });
    // 作業していないのに待つ理由がないのは、送るきっかけがなくなったとき（ノートの準備を待つ間に始めた圧縮が、途中で止まったなど）
    if (!working && waiting === null) return view(`${place}へ移りましたが、まだ送っていません`, { cancel, ...start("send") });
    return view(`${place}へ移りました。まもなく送ります`, { cancel });
  }
  if (move.cleanup_failed && wait !== null) return view(`${place}へ移る予約の作りかけを、片付けられませんでした`, { ...start("retry"), leave: "片付けずに外す" });
  if (wait === "failed") return view(`${place}へ移れませんでした`, start("retry"));
  // 作りかけが残っていれば、片付けてから作り直す
  if (wait === "restarted") return view(`アプリを起動し直したので、${place}へ移る予約を止めています`, start(stage === "waiting" ? "start" : "retry"));
  // 別の指示が最後まで終われば自動で動くなら、順番を待つ予約と同じに書く
  if (wait === "stopped" && !queue.reserved_follows) return view(`前の作業が途中で止まったので、${place}へ移らずに待っています`, start("start"));
  if (stage !== "waiting") return view(makingText(row), { working: true });
  // 引き継ぎの用意ができているのに "handoff" なのは、前に並んだ圧縮・消去が引き継ぎを待っているとき（予約は先に進められる）
  const behindAction = waiting === "handoff" && !queue.handoff_held;
  // ノートの準備・作業場所の片付けの間は、押しても始まらない
  const stuck = waiting === "note" || waiting === "workplace";
  if (held !== null && !behindAction) return view(`${held}（${place}へ移る予約）`, stuck ? {} : start("start"));
  // 作業していないのに待つ理由がないのは、動くきっかけがなくなったとき（前の指示を消した・送る準備の間に止めたなど）
  if (!working && (waiting === null || behindAction)) return view(`${place}へ移る予約が止まっています`, start("start"));
  const hold = skipsHold(move, ahead) ? null : heldAfter(queue, ahead);
  if (hold !== null) return view(`${HOLD_TEXTS[hold]}（${place}へ移る予約）`, start("start"));
  return view(ahead > 0 ? `前の ${ahead} 件が済んだら、${place}へ移ります` : `作業が終わったら、${place}へ移ります`);
}

/**
 * 人が何もしなくても、予約が進んで頼む文を送るところまで行くか（送信待ちが止まっている・確かめの答えを待っているなら false）。
 * row が列にないのは、もう送っているところ
 */
export function reservationProceeds(row: ReservedRow, queue: Pick<QueueState, "messages" | "paused" | "paused_until_end" | "stops" | "waiting" | "restart_held">): boolean {
  const at = queue.messages.findIndex((m) => m.id === row.id);
  if (at < 0) return true;
  const { wait, stage } = row.move;
  if (wait !== null) return false;
  if (stage === "making" || stage === "made") return true;
  // 作業中でないのに待つ理由がなければ、動くきっかけがない
  if (skipsHold(row.move, at)) return queue.waiting === "busy";
  if (heldAfter(queue, at) !== null) return false;
  return queue.waiting === "busy" || queue.waiting === "reservation";
}

/** 予約を先に動かすと、予約より前の指示が移った先で動くことを確かめる文（前に指示がなければ null） */
export const overtakeNote = (ahead: number): string | null => (ahead > 0 ? `前の ${ahead} 件は、移った先で動きます` : null);
