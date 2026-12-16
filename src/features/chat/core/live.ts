// 画面に配る作業中の様子 liveOf と送信待ちの様子 queueStateOf（チャットの詳細の live・SSE の chat_live・送信待ちを変える API の応答で同じ形）
import { reconnectStateOf } from "@/features/chat/core/run/machine/recovery";
import { holdOf, isBusy, noCompaction, queuePaused, turnOf, waitingEdit } from "@/features/chat/core/run/machine/state";
import type { ChatRunState } from "@/features/chat/core/run/machine/types";
import type { ChatLive, QueueState, WorkPhase } from "@shared/chat/chatLive";
import { isQueueAction, queueActionOf } from "@shared/chat/queueActions";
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
    queue: queueStateOf(runtime),
    background,
    retry,
    reconnect: reconnectStateOf(s.gates.recovery),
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
    compaction: { awaiting: compaction.awaiting, after_turn: compaction.afterTurn, done: compaction.done },
    input_closed: turn?.tell === "closed",
  };
}

/** 作業の段階（作業していない / 送る準備 / 圧縮中 / 圧縮前指示から圧縮が終わるまで / 圧縮したやり取りの途中 / ふつうの作業）。重なったら前のものを出す */
function phaseOf(s: ChatRunState): WorkPhase {
  const turn = turnOf(s);
  const { kind } = s.phase;
  if (!turn) return kind === "preparing" || kind === "settling" ? kind : "idle";
  const { running, awaiting, done } = turn.compaction;
  return running ? "compacting" : awaiting ? "awaiting_compact" : done ? "compacted" : "running";
}

/** 送信待ちの様子 */
export function queueStateOf(runtime: ChatRun): QueueState {
  const s = runtime.run;
  const { later, stops, now } = s.outbox;
  const paused = queuePaused(s);
  const head = later[0];
  const hold = head && s.gates.gateHold?.item_id === head.id ? s.gates.gateHold : null;
  return {
    messages: later,
    paused,
    stops,
    waiting_edit: waitingEdit(s),
    now,
    waiting: head ? waitingOf(runtime, head) : null,
    reserved: head && !paused && stops[0] !== 0 ? queueActionOf(head) : null,
    hold,
    sending: [...runtime.sending],
  };
}

/** 送信待ちの頭が待っている理由（送る順が来ていれば null） */
function waitingOf(runtime: ChatRun, head: QueueState["messages"][number]): QueueState["waiting"] {
  const s = runtime.run;
  const handoff = runtime.handoff();
  if (isBusy(s)) return "busy";
  if (s.gates.recovery?.holds) return "recovery";
  if (s.outbox.paused || s.outbox.stops[0] === 0) return "paused";
  if (s.gates.restart?.queued) return "hold";
  if (handoff && (handoff.state !== "ready" || isQueueAction(head))) return "handoff";
  if (s.gates.trust) return "trust";
  if (s.gates.gateHold && s.gates.gateHold.item_id === head.id) return "gate";
  return waitingEdit(s) ? "editing" : null;
}
