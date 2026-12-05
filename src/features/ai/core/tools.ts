// AI のつなぎ込みが出す AI のツール（kickoff_chat の get_usage。定義と中身）: プランの使用枠の残りを返す（このチャットの AI か、枠を読める AI のすべて）。読むだけなので聞かずに返す
import { z } from "zod";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { CODEX_CREDIT_STATE_HINTS, CODEX_CREDIT_STATE_LABELS, codexCreditStateOf, extraUsageSpendText, OVERAGE_STATE_HINTS, OVERAGE_STATE_LABELS, overageStateOf } from "@shared/ai/overage";
import { PROVIDERS } from "@shared/ai/providers";
import type { UsageWindow } from "@shared/ai/types";
import { PLAN_USAGE_PROVIDERS, paysByCredits, paysOverage, usageErrorOf, type ProviderUsage } from "@shared/ai/usage";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";

/** 使用枠の 1 つの文（「5 時間: 42% 使用（残り 58%）・2026-11-13T15:00:00Z にリセット」） */
function windowText(w: UsageWindow): string {
  if (w.utilization === null) return `${w.label}: まだ始まっていません`;
  const used = Math.round(w.utilization);
  const reset = w.resets_at ? `・${w.resets_at} にリセット` : "";
  return `${w.label}: ${used}% 使用（残り ${Math.max(0, 100 - used)}%）${reset}${w.detail ? `（${w.detail}）` : ""}`;
}

/** プランの名前に出す AI の短い名前（「Claude」） */
const planName = (id: ProviderId) => PROVIDERS[id].short ?? PROVIDER_LABELS[id];

/** 上限を超えたあとの支払いの様子（意図せず課金していないか。Claude は超過分とこの請求期間の額、Codex はクレジット） */
function spendLines(u: ProviderUsage): string[] {
  if (paysByCredits(u.provider)) {
    const state = codexCreditStateOf(u.pay_as_you_go);
    return [`${CODEX_CREDIT_STATE_LABELS[state]}（${CODEX_CREDIT_STATE_HINTS[state]}）`];
  }
  if (!paysOverage(u.provider)) return [];
  const state = overageStateOf(u.pay_as_you_go);
  const spend = extraUsageSpendText(u.pay_as_you_go);
  return [`${OVERAGE_STATE_LABELS[state]}（${OVERAGE_STATE_HINTS[state]}）`, ...(spend ? [spend] : [])];
}

/** プランの使用枠を AI に返す文にする（枠はその AI が返した並びと数のまま。週の枠だけのプランもある） */
export function usageText(u: ProviderUsage): string {
  const name = planName(u.provider);
  const error = usageErrorOf(u);
  if (u.status !== "ok") return `${name} のプランの使用枠は取得できません（${error ?? u.message ?? "API キーで使っているなど"}）。`;
  const lines = [
    `${name} のプランの使用枠（${u.fetched_at} に取得${u.plan ? `・プラン ${u.plan}` : ""}）:`,
    ...(u.windows.length > 0 ? u.windows.map(windowText) : ["使用枠の情報はありません"]),
    ...spendLines(u),
    ...u.notes,
  ].map((line, i) => (i === 0 ? line : `- ${line}`));
  if (error) lines.push(`（最新の取得に失敗したため、前に取った値です: ${error}）`);
  return lines.join("\n");
}

/** 枠を読める AI の名前（「Claude・Codex・Gemini」） */
const planNames = PLAN_USAGE_PROVIDERS.map(planName).join("・");

/** このチャットの AI がプランの枠を読めないときの文 */
const noPlanText = (id: ProviderId) => `${PROVIDER_LABELS[id]} のプランの使用枠は Kickoff では読めません（scope: all で、${planNames} の枠を返します）。`;

/**
 * 使用枠の残りを返すツールの組（kickoff_chat の order 50。chat の読むツールの組のあとに並ぶ）。
 * 既定はこのチャットの AI の枠、scope: all で枠を読める AI（Claude・Codex・Gemini）のすべて（見られない AI はその理由）
 */
export function usageToolGroup(usage: { current(id: ProviderId): Promise<ProviderUsage> }): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 50,
    instructions: [`get_usage は、プランの使用枠（${planNames} の 5 時間・週など）の使った割合とリセットの時刻を返す。既定はこのチャットの AI の枠で、scope: all なら枠を読める AI のすべて。重い作業を続けるか決めるときの手がかりに使う。`],
    open: () => [
      defineAiTool({
        server: "kickoff_chat",
        name: "get_usage",
        description: `プランの使用枠（5 時間・週など）の使った割合とリセットの時刻（既定はこのチャットの AI、all で ${planNames} のすべて）`,
        input: { scope: z.enum(["chat", "all"]).optional().describe("chat = このチャットの AI（既定）・all = 枠を読める AI のすべて") },
        run: async ({ scope = "chat" }, turn) => {
          if (scope === "all") return (await Promise.all(PLAN_USAGE_PROVIDERS.map(async (id) => usageText(await usage.current(id))))).join("\n\n");
          const id = turn.provider as ProviderId;
          return PLAN_USAGE_PROVIDERS.includes(id) ? usageText(await usage.current(id)) : noPlanText(id);
        },
      }),
    ],
  };
}
