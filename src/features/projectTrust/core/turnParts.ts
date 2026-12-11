// 1 回の実行に足すもの（chat の TurnContributor）: まだ答えていない・使わないにした MCP を止めて始める（1 つずつ止められる AI だけ）。
// 信頼で始められない作業は、プロバイダーを動かす前に失敗で止める（送る道はどれも step の門で送信待ちに留めるが、
// 門を通らずに始める道ができても、知らないプログラムを動かさない最後の守り）
import type { TurnContributor } from "@/features/chat/core/index";
import type { TrustChecker } from "./gate";
import type { StoppedMemory } from "./stopped";

export function trustTurnParts(check: TrustChecker, memory: StoppedMemory): TurnContributor {
  return {
    name: "projectTrust",
    // ファイルの控え（5）など、ほかの contributor が何かする前に止める
    order: 0,
    contribute({ chat }) {
      const { hold, stopped } = check(chat);
      if (hold) throw new Error(hold.message);
      memory.set(chat.id, chat.project_id, stopped);
      return stopped.length > 0 ? { stoppedMcps: stopped } : null;
    },
  };
}
