// 予約した作業場所の用意と、取りやめた予約の片付けの中身（裏で動く。始める・止めるのは reservations.ts、どう作って移すかは登録された ReservedMover）
import { errorMessage } from "@shared/foundation/errors";
import type { ReservedRow, StatusBefore } from "@shared/chat/reservation";
import { ReservedMoveError, type ReservedMover, type ReservedStop } from "@/features/chat/core/reservedMover";
import { markMoved } from "@/features/chat/core/run/machine/reservation";
import { savedBoxOf } from "@/features/chat/core/run/machine/sending";
import type { Effect, ReservedEnd } from "@/features/chat/core/run/machine/types";
import { Conflict } from "@/foundation/core/errors";
import { recordEvent } from "./record";
import type { RunShell } from "./shell";

const NO_MOVER = "作業場所を移す機能がないので、予約を進められません";

/** 用意して移す関数（登録がなければ 409） */
export function requireMover(shell: RunShell): ReservedMover {
  const { reservedMover } = shell.deps;
  if (!reservedMover) throw new Conflict(NO_MOVER);
  return reservedMover;
}

export interface ReservedWorkDeps {
  /** そのチャットの予約（送っているところの行も） */
  rowOf(chatId: number): ReservedRow | null;
  /** 失敗の印を付ける前の、チャットの様子 */
  statusOf(chatId: number): StatusBefore;
  /** 終了に入ったか */
  closing(): boolean;
}

export function reservedWork(shell: RunShell, { rowOf, statusOf, closing }: ReservedWorkDeps) {
  const { runs } = shell;
  const { store } = shell.deps;

  /** 片付けずに残したものを会話に残す */
  const noteLeftover = (chatId: number, message: string) => recordEvent(store, runs.get(chatId), { type: "notice", message, leftover: true });

  /** 用意して移す（null = アプリの終了で抜けた。行も段階も変えない） */
  const make = async (chatId: number, item: ReservedRow, signal: AbortSignal): Promise<ReservedEnd | null> => {
    const { id } = item;
    const chat = store.chats.get(chatId);
    if (!chat) return null;
    const stopped = () => (signal.aborted ? (signal.reason as ReservedStop) : null);
    const save = (patch: Parameters<Parameters<ReservedMover["run"]>[2]["save"]>[0]) => void shell.dispatch(chatId, { type: "reserved_progress", id, patch });
    /** 途中で終わった（取りやめたなら、作りかけが残ったときだけ理由を出す） */
    const cut = (error: string, fix: Extract<ReservedEnd, { how: "failed" }>["fix"]): ReservedEnd | null => {
      if (stopped() === "shutdown") return null;
      if (stopped() === "cancel") return { how: "cancelled", error: rowOf(chatId)?.move.work ? error : null };
      return { how: "failed", error, fix, before: statusOf(chatId) };
    };
    try {
      const mover = requireMover(shell);
      let { move } = item;
      if (move.work !== null) {
        const { note, done, fix } = await mover.cleanup(chat, move, true);
        if (!done) return cut(note ?? "前に作りかけたワークツリーを片付けられませんでした", fix ?? null);
        if (note) noteLeftover(chatId, note);
        move = { ...move, work: null };
        save({ work: null });
      }
      const gate = item.gate ? shell.queueGateOf(item.gate.kind) : undefined;
      const verdict = await gate?.check(chat, item, { when: "before_move", worktree_path: move.to.path });
      if (stopped()) return cut("", null);
      if (verdict?.ok === false && !verdict.keep && !verdict.hold) return { how: "stale", notice: verdict.notice };
      await mover.run(chat, move, {
        signal,
        save,
        lock: () => {
          signal.throwIfAborted();
          shell.dispatch(chatId, { type: "reserved_locked" });
        },
        writeMoved: () => {
          const { run } = runs.get(chatId);
          store.outbox.save(chatId, savedBoxOf({ ...run, outbox: markMoved(run.outbox, id) }));
        },
        movedCommitted: () => void shell.dispatch(chatId, { type: "reserved_moved", id }),
      });
      return { how: "moved", closing: closing() };
    } catch (e) {
      return cut(errorMessage(e), e instanceof ReservedMoveError ? e.fix : null);
    }
  };

  /** 取りやめた予約の作りかけを片付ける */
  const clean = async (chatId: number, { item, notice: outdated }: Extract<Effect, { do: "clean_reserved" }>) => {
    const chat = store.chats.get(chatId);
    if (!chat) return;
    let left: { note: string | null; done: boolean };
    try {
      left = await requireMover(shell).cleanup(chat, item.move);
    } catch (e) {
      left = { note: errorMessage(e), done: false };
    }
    if (!store.chats.get(chatId)) return;
    if (left.done && left.note) noteLeftover(chatId, left.note);
    shell.dispatch(chatId, { type: "reserved_cleaned", id: item.id, notice: outdated, error: left.done ? null : (left.note ?? "作りかけたワークツリーを片付けられませんでした") });
  };

  /** ［片付けずに外す］: ［やめる］で片付けられなかった作りかけを残したまま、場所を会話に残して外す（もう片付けられなかった予約でなければ、ふつうにやめる） */
  const leave = async (chatId: number, id: string): Promise<void> => {
    const chat = shell.requireChat(chatId);
    const move = rowOf(chatId)?.move;
    const text = move?.cleanup_failed ? await requireMover(shell).leave(chat, move) : undefined;
    shell.run(chatId, { type: "reserved_cancel", id, leave: text });
  };

  return { make, clean, leave };
}
