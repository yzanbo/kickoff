// 1 回の実行に足すもの（chat の TurnContributor）: 信頼で始められない作業は、プロバイダーを動かす前に失敗で止める
// （送る道はどれも step の門で送信待ちに留めるが、門を通らずに始める道ができても、知らないプログラムを動かさない最後の守り）
import type { ChatTrustGate, TurnContributor } from "@/features/chat/core/index";

export function trustTurnParts(gate: ChatTrustGate): TurnContributor {
  return {
    name: "projectTrust",
    // ファイルの控え（5）など、ほかの contributor が何かする前に止める
    order: 0,
    contribute({ chat }) {
      const hold = gate.holdOf(chat);
      if (hold) throw new Error(hold.message);
      return null;
    },
  };
}
