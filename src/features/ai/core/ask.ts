// プロバイダーにツールなしで 1 回だけ聞く頼みのうち、決まった形のもの（チャットの名前・ノートの要約・入力欄の要約）。どの AI も ask で聞く
import type { EffortLevel } from "@shared/settings/types";
import { cleanDraftSummary, cleanTitle, draftSummaryPrompt, summarizePrompt, titlePrompt } from "@/features/ai/core/providers/askPrompts";
import { hasCapability } from "@/features/ai/core/capability";
import type { AgentProvider, AskOptions } from "@/features/ai/core/providers/types";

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

/**
 * 入力欄の依頼文を、別の AI に送る前に短く整える（入力欄の要約）。
 * model_id を省けば軽いモデル、渡せばそのモデル（null は AI の既定）。effort はいつも null 以上を渡す
 * （省くと区分の既定になり、Claude は light で low になる。要約の深さは AI の既定に任せると決めたため、ブランチ名の提案とは渡し方が違う）
 */
export async function askDraftSummary(
  provider: AskingProvider,
  input: { text: string; model_id?: string | null; effort?: EffortLevel | null; instruction?: string },
): Promise<string> {
  const options: AskOptions = input.model_id === undefined ? { model: "light", effort: null } : { modelId: input.model_id, effort: input.effort ?? null };
  return cleanDraftSummary(await provider.ask(draftSummaryPrompt(input.text, input.instruction), options));
}
