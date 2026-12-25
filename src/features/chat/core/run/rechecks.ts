// 殻の受け手のうち、送信待ちを留めた理由（プロジェクトの信頼・ノートの準備）が変わったときに、留めたチャットを見直して続きを送るもの
import type { ChatRun } from "./chatRun";
import type { RunShell } from "./shell";

/**
 * ノートの準備を待って留めたチャットを見直す: 待つ文が変わっていれば配り直し、もう待たないなら印を外して送信待ちの次を送る。
 * 印のないチャットには送らせない（ほかの理由で止まっていた送信待ちを動かさないため）。作業中なら印を残す（残るのは AI の切り替えなどの準備の間だけで、
 * その終わりに withIdleChat が見直す）。send: false なら印を外すだけ（準備の間に止めるよう頼まれた）
 */
export function recheckNoteHold(shell: RunShell, run: ChatRun, send = true) {
  if (shell.shuttingDown) return;
  const chat = shell.deps.store.chats.get(run.chatId);
  if (!chat) return;
  const wait = shell.noteWaitOf(chat);
  if (shell.runs.noteWaitUnsent(run.chatId, wait)) shell.runs.publish(run.chatId);
  if ((wait !== null && send) || !run.run.gates.note || run.busy) return;
  shell.dispatch(run.chatId, { type: "gates", patch: { note: false } });
  if (send && !chat.archived_at) shell.dispatch(run.chatId, { type: "send_next" });
}

export function rechecks(shell: RunShell) {
  return {
    /**
     * プロジェクトの信頼が変わった・作業場所を見直したとき（chatId を渡せばそのチャットだけ）: 信頼で止めていた送信待ちを見直す。
     * 始められるようになったら回答待ちを外して送信待ちの次を送り、待たない理由（信頼していない・使わないにした）に変わったら回答待ちだけ外す。
     * 送信待ちの見出しの「信頼で留めた」印も、いまの答えに合わせる（書き直し中などで送らないまま残っても、古い印を出さない）
     */
    recheckTrust(projectId: number, chatId?: number) {
      for (const run of shell.runs.all()) {
        if (chatId !== undefined && run.chatId !== chatId) continue;
        if (run.outbox.later.length === 0 && !shell.trustAsks.has(run.chatId)) continue;
        if (shell.deps.store.chats.get(run.chatId)?.project_id !== projectId) continue;
        const hold = shell.trustHoldOf(run.chatId);
        if (!hold?.awaits) shell.trustAsks.withdraw(run.chatId);
        if (run.outbox.later.length > 0 && run.run.gates.trust !== (hold !== null)) shell.dispatch(run.chatId, { type: "gates", patch: { trust: hold !== null } });
        // 移り終えて止まっている予約は、いまの答えで送るか、送らない理由を出す
        if (!run.busy) shell.dispatch(run.chatId, { type: "reserved_trust" });
        if (!hold && !run.busy) shell.dispatch(run.chatId, { type: "send_next" });
      }
    },

    /** ノートの準備の様子が変わったとき（ノートの準備を待つかを答える機能が呼ぶ）: そのノートのチャットを見直す */
    recheckNote(projectId: number, notePath: string) {
      if (shell.shuttingDown) return;
      for (const run of shell.runs.all()) {
        const chat = shell.deps.store.chats.get(run.chatId);
        if (chat?.project_id === projectId && chat.note_path === notePath) recheckNoteHold(shell, run);
      }
    },
  };
}
