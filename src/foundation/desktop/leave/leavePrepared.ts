// 画面が先に確かめてもらい、仕事（タスクの削除など）が済むのを待っている間の預かり（Electron に依らない）。
// 待っている間は全部のウィンドウの入力を止めているので、終える頼みが来なくなったら必ず戻す: 頼んだ画面がなくなった・仕事が返ってこない
import type { LeaveFinish, LeaveScope } from "@shared/foundation/ipc";
import type { Timers } from "@shared/foundation/time";
import type { LeaveEnd } from "./leaveSession";

/** 仕事を待つ上限（API には時間切れがない。過ぎたら、捨てたものも戻して入力を戻す） */
export const PREPARED_LIMIT_MS = 30_000;

export interface PreparedDeps {
  confirm(scope: LeaveScope, action: string): Promise<LeaveEnd>;
  /** 範囲の別ウィンドウを閉じる */
  close(heads: readonly string[]): void;
  timer: Timers["timer"];
  /** 上限を過ぎて入力を戻した */
  onExpired(): void;
}

interface Waiting {
  asker: number;
  scope: LeaveScope;
  end: Extract<LeaveEnd, { ok: true }>;
  stopTimer(): void;
}

export function createPreparedLeaves({ confirm, close, timer, onExpired }: PreparedDeps) {
  const waiting = new Map<number, Waiting>();
  /** 確かめている途中の頼み（lost = 頼んだ画面がなくなった） */
  const confirming = new Set<{ asker: number; lost: boolean }>();
  let lastId = 0;

  const end = async (id: number, how: LeaveFinish): Promise<void> => {
    const w = waiting.get(id);
    if (!w) return;
    if (how === "discard") return w.end.discard();
    waiting.delete(id);
    w.stopTimer();
    if (how === "undo") await w.end.undo();
    if (how === "close") {
      await w.end.discard();
      close(w.scope.windows);
    }
    w.end.release();
  };

  return {
    /** 確かめる（進んでよければ、終えるときに渡す番号。やめたら null） */
    async prepare(asker: number, scope: LeaveScope, action: string): Promise<number | null> {
      const mine = { asker, lost: false };
      confirming.add(mine);
      const result = await confirm(scope, action).finally(() => confirming.delete(mine));
      if (!result.ok) return null;
      if (mine.lost) {
        result.release();
        return null;
      }
      const id = ++lastId;
      const stopTimer = timer(() => {
        onExpired();
        void end(id, "undo");
      }, PREPARED_LIMIT_MS);
      waiting.set(id, { asker, scope, end: result, stopTimer });
      return id;
    },
    /** 仕事を終える（頼んだ画面からだけ。もう終えていれば何もしない） */
    finish: async (asker: number, id: number, how: LeaveFinish): Promise<void> => (waiting.get(id)?.asker === asker ? end(id, how) : undefined),
    /** 画面が閉じた・落ちた・読み込み直した: 終える頼みがもう来ないので、入力を戻す */
    lost(asker: number): void {
      for (const mine of confirming) if (mine.asker === asker) mine.lost = true;
      for (const [id, w] of waiting) if (w.asker === asker) void end(id, "release");
    },
  };
}
