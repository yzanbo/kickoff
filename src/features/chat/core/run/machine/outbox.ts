// 出す箱から次に出すものを決める（純粋）: 預かりの頭をいまの作業に足す・作業の終わりに預かりの頭を送る・送信待ちの頭を送る・送れない終わり方なら置いておく。
// 行の出し入れそのものは @shared/chat/outbox
import { addTop, reserve, resetOptions, takeLater, takeNext, type Outbox, type OutboxEnv } from "@shared/chat/outbox";
import { isMoveRow, skipsHold, type ReservedRow } from "@shared/chat/reservation";
import type { CompactTrigger } from "@shared/ai/turnEvents";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import type { QueuedMessage } from "@shared/chat/types";
import { beginReserved, patchReserved, unplaced } from "./reservation";
import { compactPhase, providerHandoffAllows, isBusy, queuePaused, restartGate, waitingEdit } from "./state";
import type { ChatRunState, Effect, Env } from "./types";

/** まだ会話がないので行えないとき */
export const NO_SESSION = {
  compact: "まだ会話がないので、圧縮できません",
  clear: "まだ会話がないので、消去するコンテキストがありません",
} as const;

/**
 * 作業が送れない終わり方（通信の切断・使用枠の上限・アプリの終了）をしたとき・起動したときに、預かりを置いておく: 自分の指示は、送った順のまま送信待ちのいちばん上へ
 * （「いま」は止めていても・線があっても送るものなので、線より上に。止めていたら、移した行のあとの線に置き換える）。行はそのまま移す（画面で書き直している途中でも、
 * 同じ行として続けられるように）。圧縮後指示は送信待ちに入れずに預かりに残し、次に送った作業にそのまま伝える。移すものがなければ同じ箱
 */
export function parkNow(box: Outbox): Outbox {
  const own = box.now.filter((m) => !m.post_compact);
  return own.length === 0 ? box : addTop({ ...box, now: box.now.filter((m) => m.post_compact) }, own);
}

/** 引き継ぎで選択を戻す行の選択を戻す（AI を切り替えた記録の queued_ids） */
export function resetHandoffQueue(s: ChatRunState, env: Env): ChatRunState {
  if (env.providerHandoff === null || env.providerHandoffQueued.length === 0) return s;
  const outbox = resetOptions(s.outbox, env.providerHandoffQueued);
  return outbox === s.outbox ? s : { ...s, outbox };
}

/**
 * プロジェクトの信頼で新しい作業を始められなければ、送信待ちを信頼で留めた印（gates.trust）を付けた状態を返す（始めてよければ null）。
 * 人の答えを待つ理由なら、回答待ちにする命令も足す。作業場所の設定ファイルを読むので、送るものが決まってから呼ぶ
 */
export function heldByTrust(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState | null {
  const hold = env.trustHold();
  if (!hold) return null;
  if (hold.awaits) effects.push({ do: "ask_trust", message: hold.message });
  return s.gates.trust ? s : { ...s, gates: { ...s.gates, trust: true } };
}

/** 始められないので断る文 */
export const heldNoteOf = (env: Env): string => env.heldNote ?? WORKPLACE_HELD_NOTE;

/** 作業場所の片付け中なら、留めた印（gates.workplace）を付けた状態を返す（始めてよければ null）。指示は動かさない（印が外れたら workplace_released が見直す） */
export function heldByWorkplace(s: ChatRunState, env: Env): ChatRunState | null {
  if (!env.workplaceHeld()) return null;
  return s.gates.workplace ? s : { ...s, gates: { ...s.gates, workplace: true } };
}

/** ノートの準備を待つなら、留めた印（gates.note）を付けた状態を返す（始めてよければ null）。準備が済んだら、殻の recheckNote が見直す */
export function heldByNote(s: ChatRunState, env: Env): ChatRunState | null {
  if (env.noteWait() === null) return null;
  return s.gates.note ? s : { ...s, gates: { ...s.gates, note: true } };
}

/** 送る準備に入る（始めたので、信頼・片付け・ノートの準備で留めた印は外す） */
const preparing = (s: ChatRunState): ChatRunState => ({
  ...s,
  phase: { kind: "preparing", why: "send", stopRequested: false },
  gates: s.gates.trust || s.gates.workplace || s.gates.note ? { ...s.gates, trust: false, workplace: false, note: false } : s.gates,
});

/**
 * 指示を新しい作業として動かす（送る準備に入る。圧縮後指示なら圧縮後指示の作業。fresh: 送信待ちに入れずに新しく送った指示）。
 * 止まった作業の続きの行は、その一続きの作業を引き継ぐ。初めの作業場所へまだ移り終えていないチャットでは、始めずに予約の後ろへ置く（呼ぶ側が先に断る。最後の守り）
 */
export function startItem(s: ChatRunState, item: QueuedMessage, from: "user" | "queue" | "held", effects: Effect[], fresh = false): ChatRunState {
  if (unplaced(s)) return { ...s, outbox: addTop(s.outbox, [item]) };
  effects.push({ do: "start_turn", turn: item.post_compact ? "post_compact" : "message", item, from, ...(fresh ? { fresh: true as const } : {}), ...(item.work_chain ? { chain: item.work_chain } : {}) });
  return { ...preparing(s), sending: from === "user" ? null : { item, from } };
}

/**
 * 続けての圧縮（圧縮前指示の作業が終わったあと）を、プロジェクトの信頼で始められないので、送信待ちのいちばん上の圧縮の行として予約する。
 * 行に始まり方を持たせる（あとでその行まで来たとき、圧縮前指示を送り直さずに圧縮だけをするため）
 */
export function reserveCompactAfter(box: Outbox, trigger: CompactTrigger, env: OutboxEnv): Outbox {
  const next = reserve(box, "compact", env);
  const [head, ...rest] = next.later;
  return head ? { ...next, later: [{ ...head, compact_trigger: trigger }, ...rest] } : next;
}

/**
 * 圧縮を動かす（作業していないとき。圧縮前指示があれば、先にその指示を 1 回の作業として送り、最後まで終わってから圧縮する）。
 * trigger を渡すのは、圧縮前指示の作業がもう終わっているとき（その始まり方で圧縮だけをする。その作業の続きなので、一続きの作業を引き継ぐ）
 */
export function startCompact(s: ChatRunState, env: Env, trigger: CompactTrigger | null, effects: Effect[]): ChatRunState {
  if (unplaced(s)) return s;
  if (trigger === null && env.preCompact) effects.push({ do: "start_turn", turn: "pre_compact", item: null, text: env.preCompact, from: "user" });
  else effects.push({ do: "start_turn", turn: "compact", item: null, trigger: trigger ?? "manual", from: "user", ...(trigger !== null && s.chain ? { chain: s.chain } : {}) });
  return preparing(s);
}

/**
 * 預かりの頭を、いまの作業に足す（足している途中の行があれば、その結果を待つので、圧縮後指示を頭に置けば自分の指示はその次になる）。
 * 書き直している行・圧縮中と圧縮前指示から圧縮が終わるまで・足す関数がまだないか閉じたときは待つ（作業の終わりに新しい作業として送る）
 */
export function pumpNow(s: ChatRunState, effects: Effect[]): ChatRunState {
  const p = s.phase;
  const head = s.outbox.now[0];
  if (p.kind !== "turn" || p.telling !== null || !head || s.editing.now.includes(head.id)) return s;
  if (compactPhase(p.compaction) || p.tell !== "open") return s;
  effects.push({ do: "tell", turnId: p.id, item: head });
  return { ...s, phase: { ...p, telling: head.id } };
}

/**
 * 作業していないときに、預かりの頭を新しい作業として送る（送信待ちより先。止めていても・線があっても）。残りはその作業に足す。
 * 頭を書き直している間は送らない（書き直しが終わったら送る）。プロジェクトの信頼で始められなければ、送れない終わり方と同じく送信待ちの頭へ置く。
 * 作業場所の片付け中なら、預かりのまま留める。アプリを終えるところなら始めない（止める作業を集めたあとなので、始めると止める相手に入らない。残したものは起動したときに聞く）
 */
export function deliverNow(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  const head = s.outbox.now[0];
  if (!head || env.shuttingDown || isBusy(s) || s.editing.now.includes(head.id)) return s;
  if (unplaced(s)) return { ...s, outbox: parkNow(s.outbox) };
  const cleaning = heldByWorkplace(s, env);
  if (cleaning) return cleaning;
  const held = heldByTrust(s, env, effects);
  if (held) return { ...held, outbox: parkNow(held.outbox) };
  return startItem({ ...s, outbox: { ...s.outbox, now: s.outbox.now.slice(1) } }, head, "held", effects);
}

/**
 * 準備が済んだ・片付けの印が外れたとき: 預かりの頭を送り、預かりがなければ送信待ちの次を送る。
 * 作業していないのに残っている圧縮後指示は、次に送る指示と一緒に伝えるので、それだけでは送らない
 */
export function deliverNext(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  const head = s.outbox.now[0];
  // 移り終えた予約の頼む文は、預かりより先に送る（預かりは、その作業の初めに伝わる）
  if (s.outbox.later[0]?.move?.stage === "moved") return pumpLater(s, env, effects);
  return head && !head.post_compact ? deliverNow(s, env, effects) : pumpLater(s, env, effects);
}

/**
 * 送信待ちの頭を送る（作業の終わり・自動で送るに戻した・線や書き直しが外れたとき）。作業中・アプリを終えるところ・引き継ぎを確かめるまで・起動したときの確かめで送信待ちを
 * 聞いている間・書き直しを待つ間・止めている・先頭の上に線があるときは送らない（列が空なら、すべて送ったあとの線も外す）。
 * プロジェクトの信頼で始められない・作業場所の片付け中・ノートの準備を待つときは、取り出さずに残す（消去の行も。順を変えない）。
 * 作業場所を移す予約の行が頭なら、頼む文を送る前に用意に入る（信頼は、移った先で見る）。準備を待つ間に［移って始める］を押した予約は、止めていても・線や確かめが残っていても入る。
 * 圧縮の行は圧縮し（始められなければ理由を残して次へ）、消去の行はその場で消して次へ（会話がなければそのまま次へ）
 */
export function pumpLater(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  let session = env.hasSession;
  for (;;) {
    if (env.shuttingDown || isBusy(s) || !providerHandoffAllows(env.providerHandoff)) return s;
    s = resetHandoffQueue(s, env);
    const lead = s.outbox.later[0];
    if (lead && isMoveRow(lead) && lead.move.stage === "moved") return sendMoved(s, lead, env, effects);
    if (lead && isMoveRow(lead) && skipsHold(lead.move, 0)) return heldByWorkplace(s, env) ?? heldByNote(s, env) ?? beginReserved(s, lead, effects);
    if (s.gates.restart?.queued) {
      if (s.outbox.later.length > 0) return s;
      s = answerRestartQueue(s);
    }
    const head = s.outbox.later[0];
    if ((head && !providerHandoffAllows(env.providerHandoff, head)) || waitingEdit(s) || queuePaused(s)) return s;
    if (head && isMoveRow(head)) {
      if (head.move.wait !== null || s.outbox.stops[0] === 0) return s;
      return heldByWorkplace(s, env) ?? heldByNote(s, env) ?? beginReserved(s, head, effects);
    }
    if (unplaced(s)) return s;
    const taken = takeNext(s.outbox);
    const next = taken.item;
    const held = next ? (heldByWorkplace(s, env) ?? heldByTrust(s, env, effects) ?? heldByNote(s, env)) : null;
    if (held) return held;
    s = taken.box === s.outbox ? s : { ...s, outbox: taken.box };
    if (!next) return s;
    if (next.compact) {
      if (session) return startCompact(s, env, next.compact_trigger ?? null, effects);
      effects.push({ do: "record", kind: "error", message: `送信待ちの会話の圧縮を始められませんでした: ${NO_SESSION.compact}` });
      continue;
    }
    if (next.clear) {
      if (session) effects.push({ do: "clear_session" });
      session = false;
      continue;
    }
    return startItem(s, next, "queue", effects);
  }
}

/**
 * 移り終えた予約の、頼む文を送る。一時停止・線・起動したときの確かめは見ない（［移って始める］で飛ばしたものが、残りの指示を止めるために残っているため）。
 * 送るのはこの行だけで、残りの止まり方は変えない。信頼していないなど、答えを待たない理由で始められなければ、理由を出して人の［送る］を待つ
 */
function sendMoved(s: ChatRunState, row: ReservedRow, env: Env, effects: Effect[]): ChatRunState {
  if (row.move.wait !== null) return s;
  const cleaning = heldByWorkplace(s, env);
  if (cleaning) return cleaning;
  const held = heldByTrust(s, env, effects);
  const hold = held && env.trustHold();
  if (held) return hold && !hold.awaits ? patchReserved(held, row.id, { wait: "unsent", error: hold.message, untrusted: true }) : held;
  return heldByNote(s, env) ?? startItem({ ...s, outbox: takeLater(s.outbox, row.id)!.box }, row, "queue", effects);
}

/** 起動したときの再開の確かめのうち、送信待ちを聞くのをやめる（送信待ちを自分で動かした・空になった。作業の途中で止まったことは聞き続ける） */
export function answerRestartQueue(s: ChatRunState): ChatRunState {
  const resume = s.gates.restart;
  if (!resume) return s;
  return { ...s, gates: { ...s.gates, restart: restartGate(resume.interrupted, false, resume.reserved === true) } };
}
