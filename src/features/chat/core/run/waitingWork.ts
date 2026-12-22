// 殻の受け手のうち、待っている再開（放っておくと動き出すか、続けるかを聞いてくるもの）を数える・取り消す。作業場所を片付ける・頼んだ作業をやめるときに使う。
// 数え方（machine/state.ts の waitsToResume）と取り消し方（出来事 drop_waiting）は同じものを指す。片方に足したら、もう片方にも足す
import { waitsToResume } from "@/features/chat/core/run/machine/state";
import type { RunShell } from "./shell";
import type { WorkplaceHold } from "./workplaceHolds";

export function waitingWork(shell: RunShell) {
  /** 通信・使用枠を待っている・続けるかを聞いている・止めていない送信待ちがあるチャットか（作業中なら false） */
  const waits = (chatId: number): boolean => {
    const run = shell.runs.peek(chatId);
    return run ? waitsToResume(run.run) : false;
  };
  return {
    waitsToResume: waits,
    /**
     * 待つのをやめる（指示は消さず、止めた送信待ちに残す。作業中なら何もしない）。取り消した再開があれば true。
     * hold: 片付けの中で呼ぶときの印。片付け中に届いた指示が、印を外したときに動き出さないよう、取り消したことを印に覚える
     */
    dropWaiting(chatId: number, hold?: WorkplaceHold): boolean {
      const waited = waits(chatId);
      if (hold) shell.holds.keepDropped(hold, chatId);
      if (shell.runs.peek(chatId)) shell.dispatch(chatId, { type: "drop_waiting" });
      return waited;
    },
  };
}
