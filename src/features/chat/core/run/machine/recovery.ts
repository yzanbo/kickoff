// 止まったあとの再開の決まり（純粋）: 通信の切断・使用枠の上限で止まったら送信待ちを門で止め、条件を待って再開する・聞く。起動したときの確かめに答える。
// 理由ごとに違うのは、待つ条件と文だけ（文は recoveryNotes.ts）。流れ（門を立てる・待つ・聞く・再開する・終わったら門を外す・自分で送ったらやめる）は 1 つ
import type { ReconnectState, ResumeWait } from "@shared/chat/chatLive";
import type { FailureHandling } from "@shared/chat/types";
import { marksOf } from "@shared/chat/handoff";
import { addTop, newMessage, pauseBehindReserved, setPaused } from "@shared/chat/outbox";
import { isMoveRow, reservedRowOf } from "@shared/chat/reservation";
import { restartResumePrompt, USAGE_RESUME_PROMPT } from "@shared/chat/prompts";
import { answerRestartQueue, deliverNext, heldByTrust, parkNow, pumpLater, startItem } from "./outbox";
import { patchReserved, unplaced } from "./reservation";
import { agentsNote, clockOf, RECOVERY_RULES, resumedNote } from "./recoveryNotes";
import { chained, isBusy, restartGate } from "./state";
import type { ChatRunState, Effect, Env, RecoveryGate, RunEvent, TurnOutcome, WaitFor, WatchedWait } from "./types";

export type { RecoveryGate };

/** 自動で再開する回数の上限（続けてこの回数だけ通信で止まったら、人に聞く） */
export const MAX_AUTO_RESUMES = 3;

/** 枠が戻る時刻から、聞くまでに置く余裕（時刻ちょうどではまだ断られることがあるため） */
const MARGIN_MS = 60_000;

/** 使用枠の上限で止まった作業を続けるときの指示（通信の切断は、止まったサブエージェントを添える resumePrompt。殻が記録から作り直す） */
export const USAGE_RESUME = USAGE_RESUME_PROMPT;

const withGate = (s: ChatRunState, gate: RecoveryGate | null): ChatRunState => ({ ...s, gates: { ...s.gates, recovery: gate } });
const notice = (effects: Effect[], message: string) => effects.push({ do: "record", kind: "notice", message });

/** 条件を待つ（つながる・時計がその時刻を過ぎる。満たしたら then） */
function waitFor(s: ChatRunState, gate: RecoveryGate, wait: WatchedWait, then: "resume" | "ask", effects: Effect[]): ChatRunState {
  effects.push({ do: "watch", what: wait.kind });
  return withGate(s, { ...gate, step: { at: "wait", for: wait, then } });
}

/** 再開するかを聞く（その間に自分で再開していたら聞かない = 作業中・止まったままでない） */
function ask(s: ChatRunState, gate: RecoveryGate, env: Env, effects: Effect[]): ChatRunState {
  if (!env.chatFailed || isBusy(s)) return withGate(s, { ...gate, step: { at: "idle" } });
  effects.push({ do: "ask_recovery", reason: gate.reason, ...RECOVERY_RULES[gate.reason].ask(gate) });
  return withGate(s, { ...gate, step: { at: "asking" } });
}

/**
 * 再開の指示を送る（止まったままでないとき・作業中なら送らない）。counted: 自動で再開した回数に数える。
 * 再開した作業は、止まった作業の一続きの作業を引き継ぐ（止まってから作業を動かしていないので、最後に動かした作業 = 止まった作業）
 */
function resume(s: ChatRunState, gate: RecoveryGate, env: Env, effects: Effect[], counted: boolean): ChatRunState {
  if (!env.chatFailed || isBusy(s) || unplaced(s)) return withGate(s, { ...gate, step: { at: "idle" } });
  const next = { ...gate, attempts: gate.attempts + (counted ? 1 : 0), step: { at: "resuming" as const } };
  effects.push({ do: "resume_recovery", reason: gate.reason, agents: Object.entries(gate.agents).map(([agentId, description]) => ({ agentId, description })), chain: s.chain });
  return withGate(s, next);
}

/** 枠が戻る時刻が分かったら: その時刻（＋1 分）を過ぎてから聞く（分からなければ、お知らせだけ） */
function planUsage(s: ChatRunState, gate: RecoveryGate, resetAt: string | null, effects: Effect[]): ChatRunState {
  const held = gate.holds ? "送信待ちは止めてあります。" : "";
  if (!resetAt) {
    notice(effects, `使用枠の上限に達したため止まりました。枠が戻る時刻が分からないため、戻ったらメッセージを送ると続きから再開できます。${held}`);
    return withGate(s, { ...gate, step: { at: "idle" } });
  }
  notice(effects, `使用枠の上限に達したため止まりました。${clockOf(resetAt)} に枠が戻ったら、続けるかを確かめます。${held}`);
  return waitFor(s, gate, { kind: "clock", at: Date.parse(resetAt) + MARGIN_MS }, "ask", effects);
}

/** 門を外す（keepPaused: Kickoff が止めていた送信待ちを、利用者が止めたものにして止めたままにする。聞いていたら取り下げる） */
function release(s: ChatRunState, keepPaused: boolean, effects: Effect[]): ChatRunState {
  const gate = s.gates.recovery;
  if (!gate) return s;
  if (gate.step.at === "asking") effects.push({ do: "withdraw_ask" });
  return withGate(gate.holds && keepPaused ? holdQueue(s) : s, null);
}

/** Kickoff が止めていた送信待ちを、止めたままにする。先頭の予約は一時停止では止めないので、待つ理由を付ける（付けないと、動くきっかけも進めるボタンもないまま残る） */
function holdQueue(s: ChatRunState): ChatRunState {
  const head = s.outbox.later[0];
  const held = { ...s, outbox: pauseBehindReserved(s.outbox) };
  return head && isMoveRow(head) && head.move.stage === "waiting" && head.move.wait === null ? patchReserved(held, head.id, { wait: "stopped" }) : held;
}

/**
 * 作業の終わりの段取り: 通信の切断・使用枠の上限で止まったら、送信待ちを門で止め（利用者が止めていたものはそのまま。paused は書かない =
 * 門は保存しないので、アプリを終えたら外れ、起動したときの確かめで聞く）、理由ごとの段取り（お知らせ・待つ・聞く）を始める（前の段取りは置き換え、
 * 止めた送信待ちと、通信の切断が続いている間の回数・止まったサブエージェントは引き継ぐ）。最後まで終わったら門を外して送る。止めた・ほかの理由で失敗したら、
 * 門を外して利用者が止めたものにする（自分で戻せる）
 */
export function recoveryOnEnd(s: ChatRunState, outcome: TurnOutcome, env: Env, effects: Effect[]): ChatRunState {
  const reason = outcome.network ? "reconnect" : outcome.usageLimit ? "usage_limit" : null;
  const prev = s.gates.recovery;
  if (!reason) return release(s, outcome.status !== "completed", effects);
  if (prev?.step.at === "asking") effects.push({ do: "withdraw_ask" });
  const carry = reason === "reconnect" && prev?.reason === "reconnect";
  const agents = { ...(carry ? prev.agents : {}), ...Object.fromEntries((outcome.stoppedAgents ?? []).map((a) => [a.agentId, a.description])) };
  const pausedByUser = s.outbox.paused;
  // ワークフローは前の段取りから引き継がない（続けて切れた分も、殻が記録から数え直して渡す）
  const gate: RecoveryGate = { reason, holds: (s.outbox.later.length > 0 && !pausedByUser) || (prev?.holds ?? false), attempts: carry ? prev.attempts : 0, agents, workflows: outcome.stoppedWorkflows ?? [], step: { at: "idle" } };
  if (reason === "usage_limit") {
    const reported = outcome.usageLimit?.resetsAt;
    if (reported) return planUsage(s, gate, reported, effects);
    effects.push({ do: "lookup_limit" });
    return withGate(s, { ...gate, step: { at: "lookup" } });
  }
  // 送信待ちを自分で止めていたら、自動では何も送らない（移動の前などに止めている）
  if (pausedByUser || !env.autoResumeOnReconnect) {
    const note = agentsNote(gate);
    notice(effects, `通信が切れたため止まりました。つながってからメッセージを送ると、続きから再開できます。${note ? `${note}は、サブエージェントの一覧の「再開」で続きから再開できます。` : ""}`);
    return withGate(s, gate);
  }
  // 何度再開しても続かない: 再開するかを人に聞く
  if (gate.attempts >= MAX_AUTO_RESUMES) return ask(s, gate, env, effects);
  notice(
    effects,
    (gate.attempts === 0 ? "通信が切れたため止まりました。つながったら自動で再開します。" : `自動で再開しましたが、また通信が切れました。つながったら再開します（${gate.attempts}/${MAX_AUTO_RESUMES} 回）。`) +
      resumedNote(gate),
  );
  return waitFor(s, gate, { kind: "online" }, "resume", effects);
}

/** 再開の段取りの出来事（つながった・時計・枠の戻る時刻が分かった・答えた・自動で再開しない・自分で送った・再開の指示を送り終えた・起動したときの確かめ） */
export function recoveryStep(s: ChatRunState, e: Extract<RunEvent, { type: RecoveryEventType }>, env: Env, effects: Effect[]): ChatRunState {
  const gate = s.gates.recovery;
  const step = gate?.step;
  switch (e.type) {
    case "online":
      // 片付け中は待ったままにする（見張りが次の間隔でまた渡す。ここで送って断られると、再開は 1 回しか試さないので待ちが終わる）
      if (env.workplaceHeld()) return s;
      return gate && step?.at === "wait" && step.for.kind === "online" ? (step.then === "ask" ? ask(s, gate, env, effects) : resume(s, gate, env, effects, true)) : s;
    case "clock":
      if (env.workplaceHeld()) return s;
      return gate && step?.at === "wait" && step.for.kind === "clock" && e.now >= step.for.at ? (step.then === "ask" ? ask(s, gate, env, effects) : resume(s, gate, env, effects, true)) : s;
    case "limit_found":
      return gate && step?.at === "lookup" ? planUsage(s, gate, e.at, effects) : s;
    case "answer_recovery":
      // 再開する: 数え直して、すぐ送る（また止まったら、決まりの段取りから）。やめる: 送信待ちは止めたまま（利用者が止めたものにする）
      if (!gate || step?.at !== "asking") return s;
      // 片付け中に「再開する」と答えた: 印が外れるまで待つ（人が答えたので、自動で再開した回数には数えない）
      if (e.allow && env.workplaceHeld()) return withGate(s, { ...gate, attempts: 0, step: { at: "wait", for: { kind: "workplace" }, then: "resume" } });
      return e.allow ? resume(s, { ...gate, attempts: 0 }, env, effects, false) : withGate(gate.holds ? holdQueue(s) : s, null);
    case "stop_reconnect":
      if (!gate || step?.at !== "wait" || step.for.kind !== "online") return void effects.push({ do: "reject", status: 409, message: "つながるのを待っていません" }), s;
      return withGate(s, { ...gate, step: { at: "idle" } });
    case "forget_recovery":
      // 自分で送った・消去した・移した: 待つのも聞くのもやめる（再開の指示を送っているところなら何もしない）
      return step?.at === "resuming" ? s : release(s, true, effects);
    case "recovery_resumed":
      return gate && step?.at === "resuming" ? withGate(s, { ...gate, step: { at: "idle" } }) : s;
    case "forget_interrupted":
      return forgetInterrupted(s, effects);
    case "answer_restart":
      // 片付け中は、作業を始める答えを受けない（確かめのカードを残し、片付けのあとで答え直せるように）。止めておくは何も始めないので受ける
      return e.action !== "pause" && env.workplaceHeld() ? s : answerRestart(s, e, env, effects);
    case "workplace_released":
      return workplaceReleased(s, env, effects);
    case "drop_waiting":
      return dropWaiting(s, effects);
  }
}

/**
 * 待っている再開（state.ts の waitsToResume が数えるもの）を全部やめる: 通信・使用枠の待ちも、続けるかの確かめもやめ、預かりは送信待ちの頭へ戻し、
 * 送信待ちが残れば止める（指示は消さない）。作業中・再開の指示を送っているところなら、もう続きを始めているので何もしない
 */
function dropWaiting(s: ChatRunState, effects: Effect[]): ChatRunState {
  if (isBusy(s) || s.gates.recovery?.step.at === "resuming") return s;
  s = answerRestartQueue(forgetInterrupted(release(s, true, effects), effects));
  const reserved = reservedRowOf(s.outbox.later);
  // やめたので、あとで信頼に変わっても自動では送らない
  if (reserved?.move.untrusted) s = patchReserved(s, reserved.id, { untrusted: false });
  if (reserved?.move.wait === null) s = patchReserved(s, reserved.id, { wait: reserved.move.stage === "moved" ? "unsent" : "stopped" });
  // 預かりもまとめて止めるので、前からの「止めておく」は線に置き換えない（自動で送るに戻したとき、預かりのあとでもう一度止まらないように）
  const wasPaused = s.outbox.paused;
  const outbox = parkNow(wasPaused ? { ...s.outbox, paused: false } : s.outbox);
  return { ...s, gates: { ...s.gates, workplace: false }, outbox: wasPaused ? setPaused(outbox, true) : pauseBehindReserved(outbox) };
}

/**
 * 作業場所の片付け中の印が外れた: 片付けが終わるのを待っていた再開をし、印のせいで留めた預かり・送信待ちを見直す。
 * どちらもなければ何もしない（片付けの前から止まっていた送信待ちを、勝手に送らない）
 */
function workplaceReleased(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  if (env.workplaceHeld()) return s;
  const gate = s.gates.recovery;
  const kept = s.gates.workplace;
  if (kept) s = { ...s, gates: { ...s.gates, workplace: false } };
  if (gate?.step.at === "wait" && gate.step.for.kind === "workplace") {
    s = resume(s, gate, env, effects, false);
    // 再開したら、留めた指示はその作業の終わりに送る
    if (s.gates.recovery?.step.at === "resuming") return s;
  }
  return kept ? deliverNext(s, env, effects) : s;
}

/** 再開の段取りの出来事の種類 */
export type RecoveryEventType = "online" | "clock" | "limit_found" | "answer_recovery" | "stop_reconnect" | "forget_recovery" | "recovery_resumed" | "forget_interrupted" | "answer_restart" | "workplace_released" | "drop_waiting";

/** 自分で送った: 前回の終了で止まった作業を続けるかは、もう聞かない（印も外す）。送信待ちを聞いていれば、それは聞き続ける */
function forgetInterrupted(s: ChatRunState, effects: Effect[]): ChatRunState {
  const resume = s.gates.restart;
  if (!resume?.interrupted) return s;
  effects.push({ do: "resume_pending", value: false });
  return { ...s, gates: { ...s.gates, restart: restartGate(false, resume.queued, resume.reserved === true) } };
}

/**
 * 起動したときの再開の確かめに答える（印を外し、次の起動でも聞かない）。送る: 送信待ちだけを送る / 続ける: 中断した作業を続けるよう頼み（止まったサブエージェントの
 * 再開も）、送信待ちはその作業が終わってから送る（中断していなければ、送ると同じ）/ 止めておく: 送信待ちは止めておく。自分で送って作業中なら、続けるは頼まない。
 * 途中で切れた作業の失敗は、送る・続けるなら作業が始まって消え、止めておくなら確認したにする（答えたので、もう手当ての要る失敗として数えない）
 */
function answerRestart(s: ChatRunState, e: Extract<RunEvent, { type: "answer_restart" }>, env: Env, effects: Effect[]): ChatRunState {
  const resume = s.gates.restart;
  if (!resume) return s;
  if (resume.interrupted) effects.push({ do: "resume_pending", value: false });
  s = { ...s, gates: { ...s.gates, restart: null } };
  // 予約は、送るなら順番どおりに、続けるなら続けた作業が最後まで終わったら動く（作りかけは残し、用意に入るときに片付ける）
  const reserved = reservedRowOf(s.outbox.later);
  if (reserved?.move.wait === "restarted" && e.action !== "pause") s = patchReserved(s, reserved.id, { stage: "waiting", wait: e.action === "continue" && resume.interrupted ? "stopped" : null });
  if (e.action === "pause" && resume.interrupted) effects.push({ do: "acknowledge_failure" });
  if (e.action === "pause") return resume.queued ? { ...s, outbox: setPaused(s.outbox, true) } : s;
  if (isBusy(s)) return s;
  if (e.action === "continue" && resume.interrupted && !unplaced(s)) {
    // 前回の終了で止まった作業の続きなので、保存しておいた一続きの作業を引き継ぐ
    const item = chained(newMessage(env, restartResumePrompt(e.agents), {}, [], marksOf({ resume_workflows: e.workflows })), s.chain);
    // プロジェクトの信頼で始められなければ、続ける指示を送信待ちのいちばん上に置く（信頼したら、送信待ちより先に送る）
    const held = heldByTrust(s, env, effects);
    if (held) return { ...held, outbox: addTop(held.outbox, [item]) };
    effects.push({ do: "reply", result: "sent", id: null });
    return startItem(s, item, "user", effects);
  }
  return resume.queued ? pumpLater(s, env, effects) : s;
}

/**
 * 自動で再開する見込みがあるか（つながるのを待つ・枠の戻る時刻を調べる・その時刻を待つ・再開の指示を送っている）。失敗の扱いの「再開を待っている」
 * （失敗と見せない）。人の手が要る（回数の上限を超えて聞く・枠の戻る時刻が分からない・自動で再開しない設定・自分で止めていた）なら false で、失敗と見せる
 */
export function awaitsResume(gate: RecoveryGate | null): boolean {
  const at = gate?.step.at;
  return at === "wait" || at === "lookup" || at === "resuming";
}

/** 作業の終わりに書く失敗の扱い（失敗で終わり、自動で再開する見込みがあれば再開を待っている。ほかは、なし = 失敗なら失敗と見せる） */
export const failureHandlingAtEnd = (status: TurnOutcome["status"], gate: RecoveryGate | null): FailureHandling | null => (status === "failed" && awaitsResume(gate) ? "awaiting_resume" : null);

/** 画面に出す、つながったら自動で再開するのを待っているところ（作業中の様子の reconnect。待っていなければ null） */
export function reconnectStateOf(gate: RecoveryGate | null): ReconnectState | null {
  if (gate?.step.at !== "wait" || gate.step.for.kind !== "online") return null;
  return { attempts: gate.attempts, max: MAX_AUTO_RESUMES, agents: Object.values(gate.agents), workflows: gate.workflows };
}

/** 待つ条件ごとの、待ちの様子（使用枠は、聞く時刻に足した余裕を引いて、枠の戻る時刻に戻す） */
function waitOf(wait: WaitFor): ResumeWait {
  switch (wait.kind) {
    case "online":
      return { kind: "reconnect" };
    case "clock":
      return { kind: "usage_limit", resets_at: new Date(wait.at - MARGIN_MS).toISOString() };
    case "workplace":
      return { kind: "workplace" };
  }
}

/**
 * 止まった作業の再開を待っている様子（作業中の様子の resume_wait。作業中・待っていなければ null）。state.ts の waitsToResume（片付けると取り消される待ち）とは
 * 分ける: あちらは送信待ちも数え、再開の指示を送っているところは数えない
 */
export function resumeWaitOf(s: ChatRunState): ResumeWait | null {
  if (isBusy(s)) return null;
  if (s.gates.restart?.interrupted || s.gates.restart?.queued) return { kind: "asking" };
  const step = s.gates.recovery?.step;
  if (step === undefined || step.at === "idle") return null;
  if (step.at === "wait") return waitOf(step.for);
  return step.at === "lookup" ? { kind: "usage_limit", resets_at: null } : { kind: step.at };
}
