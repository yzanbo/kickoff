// プロバイダーにツールなしで 1 回だけ聞く頼みのうち、決まった形のもの（チャットの名前・ノートの要約・ブランチの名前）。どの AI も ask で聞く
import { branchPrompt, cleanBranchSlug, cleanTitle, summarizePrompt, titlePrompt } from "@/features/ai/core/providers/askPrompts";
import type { AgentProvider } from "@/features/ai/core/providers/types";

type AskingProvider = AgentProvider & Required<Pick<AgentProvider, "ask">>;

/** ask を持つか（持たないのは対応予定の AI だけ。名前・要約・ブランチの名前に対応しているかもこれで決める） */
export const canAsk = (provider: AgentProvider | undefined): provider is AskingProvider => typeof provider?.ask === "function";

/** 最初の依頼から短いチャットの名前を作る */
export async function askTitle(provider: AskingProvider, text: string): Promise<string> {
  return cleanTitle(await provider.ask(titlePrompt(text)));
}

/** あとで読み返すノートにするため、文を短くまとめる */
export async function askSummary(provider: AskingProvider, text: string): Promise<string> {
  return (await provider.ask(summarizePrompt(text))).trim();
}

/** 作業の説明から、ブランチの名前にする英語の短い名前（小文字・数字・ハイフン）を作る（答えから作れなければ空） */
export async function askBranchSlug(provider: AskingProvider, text: string): Promise<string> {
  return cleanBranchSlug(await provider.ask(branchPrompt(text)));
}
