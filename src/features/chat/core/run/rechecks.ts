// 殻の受け手のうち、送信待ちを留めた理由（プロジェクトの信頼）が変わったときに、留めたチャットを見直して続きを送るもの
import type { RunShell } from "./shell";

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
        if (!hold && !run.busy) shell.dispatch(run.chatId, { type: "send_next" });
      }
    },
  };
}
