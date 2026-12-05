// プランの使用枠（Claude・Codex・Gemini の 5 時間・週など。アプリ全体で AI ごとに 1 つ）。初めて使うときにその AI の分だけを読み（ほかの AI の取得を待たない）、
// 以降はサーバーの知らせ（usage）で置き換える（コアが 1 分ごとと作業の終わりに読んで配る）
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { usageApi } from "@/features/ai/ui/api/usage";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";

/** その AI の分だけを読む。手で取り直したら、応答を set で入れる */
export const planUsageStore = createKeyedStore<ProviderId, ProviderUsage>({
  load: async (provider) => (await usageApi("GET /api/usage", { query: { provider } }))[0]!,
  reduce: { usage: (current, e, provider) => (e.usage.provider === provider ? e.usage : current) },
});

/** 「更新」: コアにその AI を取り直させ、応答を店に入れる */
export async function refreshPlanUsage(provider: ProviderId): Promise<void> {
  const [usage] = await usageApi("POST /api/usage/refresh", { body: { provider, force: true } });
  if (usage) planUsageStore.set(provider, usage);
}
