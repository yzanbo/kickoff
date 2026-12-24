// この作業で ultracode を効かせるか（チャットの選択と、モデルが対応しているかから）
import { effectiveUltracode, ultracodeSupportOf } from "@shared/ai/ultracode";
import type { Chat } from "@shared/chat/types";
import { providerModels, type AgentProvider, type ProviderTurnParams } from "@/features/ai/core/index";

/**
 * プロバイダーに渡す ultracode（null なら効かせない）。モデルの一覧を読むのはオンのチャットだけ（覚えがないときは 1 秒ほどかかる）。
 * 一覧が取れなければ対応は分からないまま渡し、効かなかったことはプロバイダーが知らせる
 */
export async function turnUltracode(chat: Pick<Chat, "provider" | "ultracode" | "workflow_size">, model: string | null, provider: AgentProvider): Promise<ProviderTurnParams["ultracode"]> {
  if (!chat.ultracode) return null;
  const support = ultracodeSupportOf(chat.provider, await providerModels(provider), model);
  if (support === "unsupported" || !effectiveUltracode(support, chat.ultracode)) return null;
  return { size: chat.workflow_size, support };
}
