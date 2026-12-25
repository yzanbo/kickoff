import type { QueueState } from "@shared/chat/chatLive";
import { QUEUE_ACTION_LABELS, type QueuedMessage } from "@shared/chat/types";
import { queueActionOf } from "@shared/chat/queueActions";
import { relayOf } from "@shared/chat/prompts";
import { isMoveRow } from "@shared/chat/reservation";
import { behindReservation } from "@shared/chat/queueHold";

/**
 * 案内の分かれ道に使うもの（busy: 作業中・readyForEdit: 次に送る指示を書き直していて送信の準備ができている・
 * held: 入力欄の上の確かめで決めるまで送らない = 起動したときの確かめで送信待ちを聞いている・プロジェクトの信頼で留めている・
 * autoWait: 済めば自動で送るものを待って留めている間の、「〇〇が終わったら」までの文（autoWaitOf）・head: 1 件目。作業場所を移す予約なら、待っている理由は予約の行に出す）
 */
interface HintInput {
  busy: boolean;
  readyForEdit?: boolean;
  held?: boolean;
  autoWait?: string | null;
  head?: QueuedMessage;
}

/** 人が何もしなくても、済めば送るものを待っているなら、「〇〇が終わったら」までの文（ノートの準備・作業場所の片付け。ほかは null） */
export const autoWaitOf = ({ waiting, note_wait }: Pick<QueueState, "waiting" | "note_wait">): string | null =>
  waiting === "note" ? note_wait : waiting === "workplace" ? "作業場所の片付けが終わったら" : null;

/** 1 件目が予約の案内（詳しい理由とボタンは予約の行にある。作業中は、いまの作業が終わっても進まないときだけ） */
function reservationHint(head: QueuedMessage | undefined, busy: boolean, follows: boolean | undefined): string | null {
  if (!head || !isMoveRow(head)) return null;
  const { stage, wait } = head.move;
  if (busy && !behindReservation({ messages: [head], ...(follows ? { reserved_follows: true } : {}) }, 1)) return null;
  if (wait !== null && wait !== "cancelling") return "予約の答えを待っています";
  return stage === "making" || stage === "made" ? "移り終わったら順に送ります" : "";
}

/**
 * 送信待ちの見出しの短い案内（実行中はいつも 1 件なので数えない。件数は見出しだけに出し、ボタンでくり返さない）。
 * 畳んでいても、どこで止まるか（一時停止の位置）が分かるよう、短い文で出す
 */
export function queuedHint({ paused, stops, reserved_follows }: Pick<QueueState, "paused" | "stops" | "reserved_follows">, { busy, collapsed, readyForEdit = false, held = false, autoWait = null, head }: HintInput & { collapsed: boolean }): string {
  const stopIndex = stops[0] ?? -1;
  // 詳しくは入力欄の上の確かめ（RestartResumeConfirm・TrustConfirm）に出すので、見出しは短く
  if (held) return "決めるまで送りません";
  if (autoWait) return `${autoWait}送ります`;
  if (readyForEdit) return "次の指示の送信準備ができています。書き直しを保存すると送ります";
  if (paused) return collapsed ? "止めています" : busy ? "終わっても送らずに止めておきます" : "止めています。行の「すぐ送る」で 1 件ずつ送れます";
  // 作業が終わり、1 件目の上の一時停止の線で待っている（止めておくにはしない。線を消す・動かすと続きを送る）
  if (!busy && stopIndex === 0) return collapsed ? "一時停止中" : "一時停止の線まで送りました。線を消すと続きを送ります";
  const reserved = reservationHint(head, busy, reserved_follows);
  if (reserved !== null) return reserved;
  if (!busy) return collapsed ? "自動で送れませんでした" : "自動で送れませんでした。行の「すぐ送る」で送れます";
  if (stopIndex === 0) return collapsed ? "1 件目の前で一時停止" : "終わっても送らずに一時停止します（1 件目の上に一時停止）";
  if (stopIndex > 0) return collapsed ? `${stopIndex} 件目のあとで一時停止` : `終わったら ${stopIndex} 件目まで順に送り、そこで一時停止します`;
  return collapsed ? "" : "終わったら順に送ります";
}

/**
 * 案内が止める位置（作業中）か、線で待っていること（作業が終わって 1 件目の上の線）を伝えているか（queuedHint の印の分かれ道と同じ条件）。
 * 止める印と同じ色・同じアイコンで出す
 */
export function isStopHint({ paused, stops }: Pick<QueueState, "paused" | "stops">, { busy, readyForEdit = false, held = false }: HintInput): boolean {
  const stopIndex = stops[0] ?? -1;
  return !paused && (busy ? stopIndex >= 0 : stopIndex === 0) && !readyForEdit && !held;
}

/** 畳んだ 1 行に出す「次に送る指示」（初めの行。文がなく添付だけなら、その数） */
export function nextQueuedText(message: QueuedMessage | undefined): string {
  if (!message) return "";
  const action = queueActionOf(message);
  if (action) return QUEUE_ACTION_LABELS[action];
  // サブエージェントに「あとで」伝える指示は、前置きを隠して宛先と本文の初めの行
  const relay = relayOf(message.text);
  const line = (relay ? relay.text : message.text).trim().split("\n")[0]?.trim() ?? "";
  if (relay) return `伝える → ${relay.name}: ${line}`;
  if (line) return line;
  if (isMoveRow(message) && message.move.move_only) return `${message.move.to.label}へ移る`;
  return message.attachments.length > 0 ? `添付 ${message.attachments.length} 件` : "";
}
