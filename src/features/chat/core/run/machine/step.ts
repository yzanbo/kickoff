// チャットの実行の状態機械（純粋）: 出来事を 1 件受けて、次の状態と命令（殻の Runner が実行する）を返す。
// 利用者・API の出来事は requests.ts、作業の終わりは turnEnd.ts、出す箱から次に出すものは outbox.ts
import { newMessage, placeContinuation, setPaused } from "@shared/chat/outbox";
import { recoveryStep } from "./recovery";
import { deliverNext, pumpLater, pumpNow } from "./outbox";
import { clearOf, compactOf, editingOf, preCompactToldOf, queueOf, queueSendOf, sendOf } from "./requests";
import { chained, compactionAtStart, compactPhase } from "./state";
import { afterTurn, onTurnEnded } from "./turnEnd";
import type { ChatRunState, Effect, Env, RunEvent, Step, TurnPhase } from "./types";

/**
 * 出来事を 1 件受けて、次の状態と命令を返す。断るとき（命令 reject）は状態を変えない。
 * どの出来事のあとも、預かりの頭をいまの作業に足せるなら足す（pumpNow）。足している途中の行が足せなくなったら（圧縮が始まった・足す関数がなくなった）その結果を待たない
 */
export function step(s: ChatRunState, event: RunEvent, env: Env): Step {
  const effects: Effect[] = [];
  const next = apply(s, event, env, effects);
  const rejected = effects.find((e) => e.do === "reject");
  if (rejected) return { state: s, effects: [rejected] };
  return { state: normalize(pumpNow(normalize(next), effects)), effects };
}

function apply(s: ChatRunState, e: RunEvent, env: Env, effects: Effect[]): ChatRunState {
  const p = s.phase;
  const turn = p.kind === "turn" ? p : null;
  const patchTurn = (patch: Partial<TurnPhase>): ChatRunState => (turn ? { ...s, phase: { ...turn, ...patch } } : s);
  switch (e.type) {
    case "send":
      return sendOf(s, e, env, effects);
    case "queue":
      // 断られたら step が状態を変えずに返すので、全部通るか、1 つも変えない
      return e.commands.reduce((st, command) => (effects.some((x) => x.do === "reject") ? st : queueOf(st, command, env, effects)), s);
    case "queue_send":
      return queueSendOf(s, e, env, effects);
    case "editing":
      return editingOf(s, e.lane, e.ids, env, effects);
    case "edit_hold_expired":
      return editingOf(s, e.lane, [], env, effects);
    case "compact":
      return compactOf(s, env, effects);
    case "pre_compact_told":
      return preCompactToldOf(s, e.ok, env);
    case "clear":
      return clearOf(s, env, effects, e.pump);
    case "cancel":
      // 作業中なら止める。準備の間（親の会話を写す・作業場所を移す・AI を切り替える…）と作業の終わりにすることの間は途中で止められないので、
      // 済んだら動かさない（送る準備なら動かし始めたらすぐ中断で終え、済んだあとの送信待ちの次・預かりは送らない）
      if (turn) {
        effects.push({ do: "abort_turn" });
        return patchTurn({ stopRequested: true });
      }
      return p.kind === "preparing" || p.kind === "settling" ? { ...s, phase: { ...p, stopRequested: true } } : s;
    case "begin":
      return p.kind === "idle" ? { ...s, phase: { kind: "preparing", why: e.why, stopRequested: false } } : s;
    case "prepared": {
      if (p.kind !== "preparing") return s;
      const idle: ChatRunState = { ...s, phase: { kind: "idle" } };
      if (p.stopRequested) return idle;
      if (e.next === "send_next") return pumpLater(idle, env, effects);
      // 預かりを送る。預かりがなければ、準備の間に入った送信待ちの次を送る（利用者が作業場所を移している間に入れた指示を取り残さない）
      return e.next === "deliver" ? deliverNext(idle, env, effects) : idle;
    }
    case "turn_started": {
      // 送る準備の間（親の会話を写している間）に止めるよう頼んでいたら、動かし始めたらすぐ止める（プロバイダーを動かさずに中断で終える）
      const stop = p.kind === "preparing" && p.stopRequested;
      if (stop) effects.push({ do: "abort_turn" });
      const phase: TurnPhase = { kind: "turn", id: env.newId(), turn: e.turn, tell: e.turn === "compact" ? "never" : "opening", compaction: compactionAtStart(e.turn), stopRequested: stop, telling: null, compactBy: e.compactBy };
      // 続きなら一続きの作業を引き継ぎ、新しい指示なら新しく始める（止まった作業を取り消すかを、上の機能が一続きの作業ごとに決めるため）
      return { ...s, phase, chain: e.chain ?? { id: env.newId(), started_at: env.now } };
    }
    case "tell_ready":
      return turn && (turn.tell === "opening" || turn.tell === "open") ? patchTurn({ tell: e.ready ? "open" : "opening" }) : s;
    case "tell_result": {
      if (!turn || turn.telling !== e.id) return s;
      const item = s.outbox.now.find((m) => m.id === e.id);
      const now = e.ok || e.drop ? s.outbox.now.filter((m) => m.id !== e.id) : s.outbox.now;
      // 圧縮後指示を足したら、そのやり取りが終わるまで自分の指示は足さない。足せなければ、この作業の間のこのあとの「いま」も預かる（先に預かった指示より先に入らないように）
      const compaction = e.ok && item?.post_compact ? { ...turn.compaction, done: true } : turn.compaction;
      const tell = !e.ok && !e.drop && turn.tell === "open" ? "closed" : turn.tell;
      return { ...s, outbox: { ...s.outbox, now }, phase: { ...turn, telling: null, compaction, tell } };
    }
    case "compacting":
      // 始めた時刻は、終わるまで変えない。圧縮が始まったら、この作業が終わるまで「いま」を預かる（圧縮後指示のやり取りに混ぜない）
      return turn ? patchTurn({ compaction: { ...turn.compaction, running: e.active ? (turn.compaction.running ?? { since: e.at, trigger: e.trigger }) : null, ...(e.active ? { done: true } : {}) } }) : s;
    case "compacted": {
      // 圧縮後指示は、預かった指示の先頭に置く（圧縮が終わったら、それらより先に伝える）。手で圧縮する実行は、実行の終わりまで待つ間のまま。
      // 圧縮した作業の続きなので、新しい作業として送るときも一続きの作業を引き継ぐ
      const now = e.post ? [chained({ ...newMessage(env, e.post, {}, []), post_compact: true as const }, s.chain), ...s.outbox.now] : s.outbox.now;
      const next: ChatRunState = { ...s, outbox: { ...s.outbox, now } };
      return turn ? { ...next, phase: { ...turn, compaction: { ...turn.compaction, done: true, ...(e.compactRun ? {} : { awaiting: false }) } } } : next;
    }
    case "pre_compact_injected":
      return turn ? patchTurn({ compaction: { ...turn.compaction, awaiting: true } }) : s;
    case "turn_ended": {
      const ended = onTurnEnded(s, e.outcome, env);
      effects.push(...ended.effects);
      return ended.state;
    }
    case "settled":
      if (p.kind !== "settling") return s;
      // 終了に入ると、移したあとの続きも送信待ちへ置く。止めてある送信待ちは次に起動したときに聞かないので、置いたことを残す
      if (e.closing && s.outbox.paused && s.outbox.now.some((m) => m.workplace_continuation)) effects.push({ do: "record", kind: "notice", message: "Kickoff を終えたので、AI が予約した続きの指示は送らずに送信待ちの先頭に入れました" });
      return afterTurn({ ...s, phase: { kind: "idle" } }, p.stopRequested || e.closing ? { compact: null, send: false } : p.then, env, effects);
    case "continuation": {
      // AI が予約した移動のあとの続きなので、移動を予約した作業の一続きの作業を引き継ぐ
      const placed = placeContinuation(s.outbox, chained(newMessage(env, e.text, {}, [], { workplace_continuation: true }), s.chain), e.afterFinish);
      if (placed.stopped) effects.push({ do: "record", kind: "notice", message: "送信待ちを止めているので、AI が予約した続きの指示は送らずに送信待ちの先頭に入れました" });
      return { ...s, outbox: placed.box };
    }
    case "send_next":
      return pumpLater(s, env, effects);
    case "queue_restore_head": {
      const idle: ChatRunState = p.kind === "idle" ? s : { ...s, phase: { kind: "idle" } };
      const already = idle.outbox.later.some((m) => m.id === e.item.id);
      const later = already ? idle.outbox.later : [e.item, ...idle.outbox.later];
      const stops = already ? idle.outbox.stops : idle.outbox.stops.map((k) => k + 1);
      return { ...idle, outbox: { ...idle.outbox, later, stops } };
    }
    case "gates":
      return { ...s, gates: { ...s.gates, ...e.patch } };
    case "set_paused":
      return { ...s, outbox: setPaused(s.outbox, e.paused) };
    default:
      return recoveryStep(s, e, env, effects);
  }
}

/**
 * 状態をそろえる: 送信待ちが空になったら Kickoff が止めている印・信頼・ノートの準備で留めた印は外す（片付けで留めた印は、預かりも空になったら）。足している途中の行が、もう足せない（頭でなくなった・書き直し中・圧縮が始まった・
 * 圧縮したやり取りの途中の自分の指示・足す関数がなくなった）なら結果を待たない（殻は足さずにやめ、行は預かりに残る）
 */
function normalize(s: ChatRunState): ChatRunState {
  const gate = s.gates.recovery;
  if (gate?.holds && s.outbox.later.length === 0) s = { ...s, gates: { ...s.gates, recovery: { ...gate, holds: false } } };
  if (s.gates.trust && s.outbox.later.length === 0) s = { ...s, gates: { ...s.gates, trust: false } };
  if (s.gates.note && s.outbox.later.length === 0) s = { ...s, gates: { ...s.gates, note: false } };
  if (s.gates.workplace && s.outbox.later.length === 0 && s.outbox.now.length === 0) s = { ...s, gates: { ...s.gates, workplace: false } };
  const p = s.phase;
  if (p.kind !== "turn" || p.telling === null) return s;
  const head = s.outbox.now[0];
  const tellable = head?.id === p.telling && !s.editing.now.includes(head.id) && !compactPhase(p.compaction) && !(p.compaction.done && !head.post_compact) && p.tell === "open";
  return tellable ? s : { ...s, phase: { ...p, telling: null } };
}
