// この作業で ultracode を効かせるか（チャットの選択と、モデルが対応しているかから）
import { effectiveUltracode, ultracodeSupportOf } from "@shared/ai/ultracode";
import type { ModelOption } from "@shared/ai/types";
import type { Chat } from "@shared/chat/types";
import { providerModels, type AgentProvider, type ProviderTurnParams } from "@/features/ai/core/index";
import type { Clock } from "@/foundation/core/clock";

/** モデルの一覧を待つ上限（ふつうは 1 秒ほど。返らないときに、作業を始められないままにしない） */
const MODELS_WAIT_MS = 10_000;

/**
 * プロバイダーに渡す ultracode（null なら効かせない）。モデルの一覧を読むのはオンのチャットだけ（覚えがないときは 1 秒ほどかかる）。
 * 一覧が取れない・待ちきれないときは、対応は分からないまま渡し、効かなかったことはプロバイダーが知らせる
 */
export async function turnUltracode(
  chat: Pick<Chat, "provider" | "ultracode" | "workflow_size">,
  model: string | null,
  provider: AgentProvider,
  wait: { clock: Pick<Clock, "sleep">; signal: AbortSignal },
): Promise<ProviderTurnParams["ultracode"]> {
  if (!chat.ultracode) return null;
  const support = ultracodeSupportOf(chat.provider, await modelsWithin(provider, wait), model);
  if (support === "unsupported" || !effectiveUltracode(support, chat.ultracode)) return null;
  return { size: chat.workflow_size, support };
}

/** モデルの一覧。上限まで待っても返らないか、作業が中断されたら空 */
async function modelsWithin(provider: AgentProvider, { clock, signal }: { clock: Pick<Clock, "sleep">; signal: AbortSignal }): Promise<ModelOption[]> {
  const over = new AbortController();
  const none = (): ModelOption[] => [];
  try {
    return await Promise.race([providerModels(provider), clock.sleep(MODELS_WAIT_MS, AbortSignal.any([signal, over.signal])).then(none, none)]);
  } finally {
    over.abort();
  }
}
