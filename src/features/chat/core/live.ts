// 画面に配る作業中の様子 liveOf と送信待ちの様子 publicQueueOf（チャットの詳細の live・SSE の chat_live・送信待ちを変える API の応答で同じ形）
import { reconnectStateOf, resumeWaitOf } from "@/features/chat/core/run/machine/recovery";
import { holdOf, isBusy, noCompaction, providerHandoffAllows, queuePaused, turnOf, waitingEdit } from "@/features/chat/core/run/machine/state";
import type { ChatRunState } from "@/features/chat/core/run/machine/types";
import type { ChatLive, QueueState, WorkPhase } from "@shared/chat/chatLive";
import { isQueueAction, queueActionOf } from "@shared/chat/queueActions";
import { publicRow, reservedRowOf, skipsHold } from "@shared/chat/reservation";
import type { ChatRun } from "@/features/chat/core/run/chatRun";

/** 画面に配る形 */
export function liveOf(runtime: ChatRun): ChatLive {
  const s = runtime.run;
  const { phase: p } = s;
  const turn = turnOf(s);
  const compaction = turn?.compaction ?? noCompaction();
  const phase = phaseOf(s);
  const { background, retry, drawingVisual } = runtime.display;
  const move = runtime.workplaceMove;
  return {
    queue: publicQueueOf(runtime),
    background,
    retry,
    reconnect: reconnectStateOf(s.gates.recovery),
    resume_wait: resumeWaitOf(s),
    compacting: compaction.running,
    stopping: p.kind !== "idle" && p.stopRequested,
    drawing_visual: drawingVisual,
    restart_resume: s.gates.restart,
    workplace_move: move,
    phase,
    status: runtime.chatStatus,
    provider_handoff: runtime.handoff(),
    preparing_for: p.kind === "preparing" ? p.why : null,
    compact_by: phase === "awaiting_compact" ? (turn?.compactBy ?? (compaction.afterTurn ? "manual" : "auto")) : null,
    hold: holdOf(s),
    now: s.outbox.now,
    turn_end: move ? [{ kind: "workplace_move", label: move.label }] : [],
    compaction: { awaiting: compaction.awaiting, after_turn: compaction.afterTurn },
    input_closed: turn?.tell === "closed",
  };
}

/** 作業の段階（作業していない / 送る準備 / 圧縮中 / 圧縮前指示から圧縮が終わるまで / ふつうの作業）。重なったら前のものを出す */
function phaseOf(s: ChatRunState): WorkPhase {
  const turn = turnOf(s);
  const { kind } = s.phase;
  if (!turn) return kind === "preparing" || kind === "settling" ? kind : "idle";
  const { running, awaiting } = turn.compaction;
  return running ? "compacting" : awaiting ? "awaiting_compact" : "running";
}

/** 画面へ出す送信待ちの様子（登録した側だけが読むものを落とす） */
export function publicQueueOf(runtime: ChatRun): QueueState {
  const queue = queueStateOf(runtime);
  return { ...queue, messages: queue.messages.map(publicRow), now: queue.now.map(publicRow) };
}

/** 送信待ちの様子（コアの中で読む。tasks のロックは依頼の印の中身も見る） */
export function queueStateOf(runtime: ChatRun): QueueState {
  const s = runtime.run;
  const { later, stops, now } = s.outbox;
  const paused = queuePaused(s);
  const head = later[0];
  return {
    messages: later,
    paused,
    ...(paused && !s.outbox.paused && runsToEnd(s) ? { paused_until_end: true } : {}),
    stops,
    waiting_edit: waitingEdit(s),
    now,
    waiting: head ? waitingOf(runtime, head) : null,
    handoff_held: !providerHandoffAllows(runtime.handoff()?.state ?? null),
    ...(reservedRowOf(later) && runtime.workplaceHeld() ? { workplace_held: true } : {}),
    ...(reservedFollows(s) ? { reserved_follows: true } : {}),
    ...(s.gates.restart?.queued ? { restart_held: true } : {}),
    reserved: head && !paused && stops[0] !== 0 ? queueActionOf(head) : null,
    sending: [...runtime.sending],
    note_wait: runtime.noteWait(),
  };
}

/** 作業していて、止めている途中でもないか（最後まで終わりうる） */
const runsToEnd = (s: ChatRunState): boolean => turnOf(s)?.stopRequested === false;

/**
 * 止まって待つ予約が、いまの作業が最後まで終われば動くか（圧縮とその前後の指示の作業では動かないが、予約より前にふつうの指示が残っていれば、続けて送られて、それが終われば動く。machine/reservation.ts の reservedOnEnd。利用者が止めた・起動したときの確かめで聞いている送信待ちなら、待つ理由が消えるだけで動かない）。
 * 止まった作業の再開で Kickoff が止めている分（gates.recovery）は、その作業が終われば外れるので見ない
 */
function reservedFollows(s: ChatRunState): boolean {
  const { later } = s.outbox;
  const at = later.findIndex((m) => m.move?.wait === "stopped");
  // 預かり（now）は見ない: 圧縮後指示があると、その作業に足されて終わるので、動くとは言えない
  const sends = turnOf(s)?.turn === "message" || later.slice(0, at).some((m) => !isQueueAction(m));
  return at >= 0 && sends && runsToEnd(s) && !s.gates.restart?.queued && !s.outbox.paused && !s.outbox.stops.some((k) => k <= at);
}

/** 送信待ちの頭が待っている理由（送る順が来ていれば null） */
function waitingOf(runtime: ChatRun, head: QueueState["messages"][number]): QueueState["waiting"] {
  const s = runtime.run;
  const handoff = runtime.handoff();
  if (isBusy(s)) return "busy";
  if (head.move?.wait) return "reservation";
  if (head.move && skipsHold(head.move, 0)) return handoff && handoff.state !== "ready" ? "handoff" : gateOf(s);
  if (s.gates.recovery?.holds) return "recovery";
  if (s.outbox.paused || s.outbox.stops[0] === 0) return "paused";
  if (s.gates.restart?.queued) return "hold";
  if (handoff && (handoff.state !== "ready" || isQueueAction(head))) return "handoff";
  return gateOf(s) ?? (waitingEdit(s) ? "editing" : null);
}

/** 始めようとして留めた理由（留めていなければ null） */
function gateOf({ gates }: ChatRunState): QueueState["waiting"] {
  return gates.trust ? "trust" : gates.workplace ? "workplace" : gates.note ? "note" : null;
}
