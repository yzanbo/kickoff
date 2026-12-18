// 1 回だけ聞く頼みのルート（取り決めは @shared/ai/contract.ts の aiAskContract。端末からも呼ぶ）。
// 頼み文はコアだけが持ち、目的ごとのルートにする（端末から任意の頼み文を AI に流せる道にしないため）。要約に渡した文・答えはログに出さない
import { z } from "zod";
import { aiAskContract, ASK_INSTRUCTION_MAX_CHARS, ASK_TEXT_MAX_CHARS } from "@shared/ai/contract";
import type { ProviderAskDefault } from "@shared/ai/types";
import { EFFORT_LEVELS, PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { asInvalid, Invalid } from "@/foundation/core/errors";
import { implement, textParam } from "@/foundation/core/http/implement";
import { limiter } from "@/foundation/core/system/limiter";
import { askDraftSummary, canAsk } from "@/features/ai/core/ask";
import { providerModels } from "@/features/ai/core/providers/modelCatalog";
import type { AgentProvider } from "@/features/ai/core/providers/types";

const EMPTY_ASK_DEFAULT: ProviderAskDefault = { model: null, model_label: null, effort: null };

export function askRoutes({ providers }: { providers: Record<ProviderId, AgentProvider> }) {
  const provider = textParam(z.enum(PROVIDER_IDS), (id) => providers[id as ProviderId]);
  // 要約は同時に 2 本まで（端末からの連打で CLI を並べない。どの AI の ask も 2 分で時間切れになるので、待ちの列はいつか空く）
  const run = limiter(2);
  return implement(aiAskContract, {
    context: { providerId: provider },
    "GET /api/providers/askable": {
      run: () => PROVIDER_IDS.filter((id) => canAsk(providers[id])).map((id) => ({ id, label: PROVIDER_LABELS[id] })),
    },
    // チャット欄のモデル一覧（一覧にないモデルを外す守りと同じものを覚えて使う）
    "GET /api/providers/:providerId/models": { run: ({ providerId: ai }) => providerModels(ai) },
    // 1 回だけ聞くときに既定で使うモデルと推論の深さ（読めなければ空の項目）
    "GET /api/providers/:providerId/ask-default": {
      run: async ({ providerId: ai }) => (canAsk(ai) ? ((await ai.askDefault?.().catch(() => null)) ?? EMPTY_ASK_DEFAULT) : EMPTY_ASK_DEFAULT),
    },
    "POST /api/providers/:providerId/draft-summary": {
      body: z.object({
        text: z
          .string()
          .max(ASK_TEXT_MAX_CHARS)
          .refine((t) => t.trim() !== "", "要約する文がありません"),
        model_id: z.string().min(1).nullable().optional(),
        effort: z.enum(EFFORT_LEVELS).nullable().optional(),
        instruction: z.string().max(ASK_INSTRUCTION_MAX_CHARS).optional(),
      }),
      run: async ({ providerId: ai, body }) => {
        if (!canAsk(ai)) throw new Invalid("この AI には要約を頼めません");
        // AI の失敗・時間切れは 400 にして文を画面に出す（素の Error のままだと 500 になる）
        const summary = await run(() => askDraftSummary(ai, body).catch(asInvalid));
        if (summary === "") throw new Invalid("AI の答えが空でした");
        return { summary };
      },
    },
  });
}
