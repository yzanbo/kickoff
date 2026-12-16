// プロバイダーにツールなしで 1 回だけ聞く頼みのうち、決まった形のもの（チャットの名前・ノートの要約）。どの AI も ask で聞く
import { cleanTitle, summarizePrompt, titlePrompt } from "@/features/ai/core/providers/askPrompts";
import { hasCapability } from "@/features/ai/core/capability";
import type { AgentProvider } from "@/features/ai/core/providers/types";

type AskingProvider = AgentProvider & Required<Pick<AgentProvider, "ask">>;

/**
 * 1 回だけ聞けるか（対応予定の AI・試験の設定がなく本物でない AI は聞けない）。名前・要約・ブランチの名前・SQL・ノートの整理はみなこれで決める。
 * 画面は /api/providers の capabilities の "ask"（同じ hasCapability）で同じ値を読む
 */
export const canAsk = (provider: AgentProvider | undefined): provider is AskingProvider => provider !== undefined && hasCapability(provider, "ask");

/** 最初の依頼から短いチャットの名前を作る */
export async function askTitle(provider: AskingProvider, text: string): Promise<string> {
  return cleanTitle(await provider.ask(titlePrompt(text)));
}

/** あとで読み返すノートにするため、文を短くまとめる */
export async function askSummary(provider: AskingProvider, text: string): Promise<string> {
  return (await provider.ask(summarizePrompt(text))).trim();
}
