// 殻の受け手のうち、一続きの作業（WorkChain。あるターンと、それを自動の再開・確かめで続けたターン）を上の機能に見せるもの:
// いまの一続きの作業・止まった作業とその一続きの作業・止まった作業の取り消し。どの止まった作業を取り消すかは上の機能が決める（chat はタスクを知らない）
import type { WorkChain } from "@shared/chat/types";
import type { RunShell } from "./shell";

/** 止まった作業（通信の待ち・使用枠の待ち・再開しますかの確かめ・起動したときの作業を続けますかの確かめ）の一続きの作業（分からなければ null） */
export interface StoppedWork {
  chain: WorkChain | null;
}

export function workChains(shell: RunShell) {
  return {
    /** いま・最後に動かした作業の一続きの作業（AI のツールを呼んだチャットなら、いま動いている作業のもの。まだ動かしていなければ null） */
    workChainOf(chatId: number): WorkChain | null {
      return shell.runs.peek(chatId)?.run.chain ?? shell.deps.store.chats.workChain(chatId);
    },

    /**
     * 止まった作業（作業中・止まっていなければ null）。止まってから作業を動かしていないので、最後に動かした作業の一続きの作業が止まった作業のもの。
     * 再開の指示を送っているところは、もう続きを始めているので止まったとみなさない
     */
    stoppedWork(chatId: number): StoppedWork | null {
      const run = shell.runs.peek(chatId);
      if (!run || run.busy) return null;
      const { gates, chain } = run.run;
      const at = gates.recovery?.step.at;
      return at === "wait" || at === "lookup" || at === "asking" || gates.restart?.interrupted ? { chain } : null;
    },

    /**
     * 止まった作業を取り消す（自分で送ったときと同じ道: 待つ・聞くのをやめ、起動したときに作業を続けるかも聞かない。止めていた送信待ちは止めたまま残す）。
     * 通信の待ちしか取り消せない「自動で再開しない」（stop_reconnect）は使わない
     */
    forgetStoppedWork(chatId: number): void {
      if (!shell.runs.peek(chatId)) return;
      shell.dispatch(chatId, { type: "forget_recovery" });
      shell.dispatch(chatId, { type: "forget_interrupted" });
    },
  };
}
