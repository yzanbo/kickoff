// 利用者が ⌘Q などで終えたあと、頼まれた仕事が済むのを待つ間（foundation/desktop/app/quitHold.ts）、チャットの作業を止めておく。
// 待つ間は見えないところで動くので、動いている作業を止め、新しい作業も始めない（作業場所の片付け中と同じに、断るか送信待ちに留める）。
// そのまま終われば、次の起動で続けるかを聞く。開き直したら、同じ問いをその場で出す
import { restartGate, stopsMidWork } from "./machine/state";
import { leftForRestart } from "./restartResumes";
import type { RunShell } from "./shell";

/** 待つ間に断る文（ウィンドウは隠れているので、見るのはスマホ） */
export const QUITTING_NOTE = "Kickoff を終了するところなので、始められません";

export type QuitPause = ReturnType<typeof quitPause>;

/** cancel = 止めるよう頼む（runner の cancel） */
export function quitPause(shell: RunShell, cancel: (chatId: number) => void) {
  const { store } = shell.deps;
  let active = false;
  /** 止めたチャット（開き直したら聞く。true = 作業の途中で止めた・false = 送信待ちの行を送り始めるところだった） */
  const stopped = new Map<number, boolean>();

  const stop = (chatId: number) => {
    stopped.set(chatId, true);
    // 開き直さずに終わったら、次の起動で聞く
    store.chats.setResumePending([chatId], true);
    cancel(chatId);
  };
  // 止める前に始まりかけていた作業（送る直前の照らし合わせ・親の会話を写す間など）
  shell.onTurnStarted((chatId) => void (active && stop(chatId)));

  /** 起動したときと同じ問いを出す。預かった指示も送信待ちへ移して、一緒に聞く */
  const ask = (chatId: number) => {
    const midWork = stopped.get(chatId) ?? false;
    stopped.delete(chatId);
    shell.dispatch(chatId, { type: "park_now" });
    const { queued, reserved } = leftForRestart(shell.runs.get(chatId).run);
    shell.dispatch(chatId, { type: "gates", patch: { restart: restartGate(midWork, queued, reserved), workplace: false } });
  };

  return {
    active: () => active,

    /** 新しい作業を始めさせないチャットか（開き直したあとも、止め終えて問いを出すまでは始めさせない） */
    holds: (chatId: number): boolean => active || stopped.has(chatId),

    begin(): void {
      active = true;
      for (const { chatId, run } of shell.runs.all()) {
        if (run.phase.kind === "preparing" && run.sending !== null) stopped.set(chatId, false);
        else if (stopsMidWork(run)) stop(chatId);
      }
    },

    /** 開き直した */
    end(): void {
      if (!active) return;
      active = false;
      for (const chatId of [...stopped.keys()]) if (!shell.isBusy(chatId)) ask(chatId);
      for (const { chatId } of shell.runs.all()) if (!stopped.has(chatId)) shell.dispatch(chatId, { type: "workplace_released" });
    },

    /** 作業していないに戻った（止めるより先に最後まで終わった作業は、続けるかを聞かない） */
    becameIdle(chatId: number): void {
      if (stopped.get(chatId) && store.chats.get(chatId)?.status === "completed") {
        stopped.set(chatId, false);
        store.chats.setResumePending([chatId], false);
      }
      if (!active && stopped.has(chatId)) ask(chatId);
    },

    forget: (chatId: number): void => void stopped.delete(chatId),
  };
}
