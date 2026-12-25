// 作業場所を移してから送る予約の、殻のテストの準備: 用意・移す・片付けは偽物で、手で進める。テストからだけ使う
import type { MoveReservation, ReserveMoveBody } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import { setupCore, until } from "@/app/core/testing/testCore";
import { gatedScript, ScriptedProvider } from "@/features/ai/core/testing";
import type { ReservedMoveHooks, ReservedMover } from "@/features/chat/core/reservedMover";
import { tx } from "@/foundation/core/db/tx";
import { tempDir } from "@/foundation/core/testing/tempDir";

/** 予約する移す先 */
export const NEW: ReserveMoveBody = { to: { kind: "new", branch: "feat/x", base: null }, carry: false };
/** 作りかけの情報 */
export const WORK = { made: "feat/x" };

/** 作業中のチャットと、手で進める移す関数。gates = 動いている作業を終わらせる（順に） */
export async function setupReserved() {
  const { script, gates } = gatedScript();
  /** 次の実行を、通信の切断で失敗させるか（つながったとは、確かめても答えない） */
  const cut = { next: false };
  const core = setupCore(
    new ScriptedProvider(async (params, cb, signal) => {
      if (!cut.next) return script(params, cb, signal);
      cut.next = false;
      return { status: "failed", sessionId: "s", error: "Connection error.", network: true };
    }),
    { reconnect: { check: async () => false, intervalMs: 5 } },
  );
  const { runner, store, project } = core;
  const folder = tempDir();
  const runs: { move: MoveReservation; hooks: ReservedMoveHooks; make(): void; finish(): void; fail(e: unknown): void }[] = [];
  const cleaned: MoveReservation[] = [];
  const cleanup = { note: null as string | null, done: true };
  const mover: ReservedMover = {
    plan: async (_project, chat, { to, carry }) => ({
      to: to.kind === "new" ? { kind: "new", branch: to.branch, base: to.base, path: to.branch === "feat/x" ? folder : `${folder}-${to.branch}`, label: `新しいワークツリー（${to.branch}）` } : { kind: "main", branch: null, base: null, path: null, label: "本体" },
      from: chat?.worktree_path ?? null,
      carry,
    }),
    run: (chat, move, hooks) =>
      new Promise((resolve, reject) => {
        hooks.signal.addEventListener("abort", () => {
          // 本物と同じ: 取りやめたら片付けてから投げ、アプリの終了なら片付けずに投げる
          if (hooks.signal.reason === "cancel") hooks.save({ work: null });
          reject(new Error("途中で止めました"));
        });
        runs.push({
          move,
          hooks,
          make: () => hooks.save({ stage: "made", work: WORK }),
          finish: () => {
            tx(store.db, () => {
              store.chats.write(chat.id, { worktree_path: move.to.path });
              hooks.writeMoved();
            });
            hooks.movedCommitted();
            resolve();
          },
          fail: reject,
        });
      }),
    cleanup: async (_chat, move) => {
      cleaned.push(move);
      return cleanup;
    },
    leave: async (_chat, move) => `残したまま外しました（${String(move.work?.made)}）`,
  };
  runner.provide({ reservedMover: mover });
  const chat = await runner.start({ projectId: project.id, prompt: "はじめ" });
  await until(() => gates.length === 1);
  const { id } = chat;
  const row = () => runner.reservationOf(id);
  const later = () => runner.queueState(id).messages.map((m) => m.text);
  const saved = () => store.outbox.get(id)?.later ?? [];
  const said = () => store.events.list(id).flatMap((e) => (e.type === "user" ? [e.data.text] : []));
  const notices = () => store.events.list(id).flatMap((e) => (e.type === "notice" ? [e.data.message] : []));
  const reserve = (text: string | null = "実装して", gate?: QueuedMessage["gate"]) => runner.reserveMove(id, NEW, text === null ? null : () => ({ text, ...(gate ? { gate } : {}) }));
  /** 予約して、いまの作業を終わらせ、用意に入るまで待つ */
  const making = async (...args: Parameters<typeof reserve>) => {
    const { id: rowId } = await reserve(...args);
    gates[0]();
    await until(() => runs.length === 1);
    return rowId;
  };
  return { ...core, cut, id, folder, gates, runs, cleaned, cleanup, row, later, saved, said, notices, reserve, making };
}
