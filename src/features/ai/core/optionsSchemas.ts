// AI ごとのチャットの既定の zod の形（アプリの設定・プロジェクトの既定で同じ）
import { z } from "zod";
import { AUTO_COMPACT_TOKENS_MAX, AUTO_COMPACT_TOKENS_MIN } from "@shared/ai/autoCompact";
import { providerCan } from "@shared/ai/providers";
import { EFFORT_LEVELS, PERMISSION_MODES, PROVIDER_IDS } from "@shared/settings/types";

/** 自動圧縮の上限（範囲だけを確かめ、画面の選択肢とは照らさない: 選択肢を減らしても、保存した値を送り直せるように） */
export const autoCompactTokensSchema = z.number().int().min(AUTO_COMPACT_TOKENS_MIN).max(AUTO_COMPACT_TOKENS_MAX).nullable();

/** チャットの選択の既定の 1 つ（モデルの null はその AI の既定） */
const chatOptionsDefaults = z.object({
  model: z.string().min(1).max(100).nullable(),
  effort: z.enum(EFFORT_LEVELS).nullable(),
  permission_mode: z.enum(PERMISSION_MODES),
  fast_mode: z.boolean(),
  auto_compact_tokens: autoCompactTokensSchema,
});
/** Claude Code はその AI の既定のモデルを持たないので、モデルを null にしない */
const claudeModelChosen = (defaults: Partial<Record<string, { model?: string | null }>>) => defaults.claude?.model !== null;
const CLAUDE_MODEL = "Claude Code の既定のモデルを選んでください";
/** 自動圧縮の上限を渡せない AI に、量を指定していない */
const autoCompactSupported = (defaults: Partial<Record<string, { auto_compact_tokens?: number | null }>>) =>
  PROVIDER_IDS.every((id) => providerCan(id, "auto_compact_window") || defaults[id]?.auto_compact_tokens == null);
const AUTO_COMPACT_UNSUPPORTED = "この AI は、自動圧縮の上限の指定にまだ対応していません";

/** AI ごとのチャットの既定（AI の ID → 選択）。アプリの設定は AI ごとに項目をすべて送る */
export const providerDefaultsSchema = z.partialRecord(z.enum(PROVIDER_IDS), chatOptionsDefaults).refine(claudeModelChosen, CLAUDE_MODEL).refine(autoCompactSupported, AUTO_COMPACT_UNSUPPORTED);
/** プロジェクトのその AI のチャットの既定（書いた項目だけ。書いていない項目はアプリのその AI の既定に従う） */
export const projectAiDefaultsSchema = z
  .object({ provider: z.enum(PROVIDER_IDS), options: chatOptionsDefaults.partial().strict() })
  .refine((body) => claudeModelChosen({ [body.provider]: body.options }), CLAUDE_MODEL)
  .refine((body) => autoCompactSupported({ [body.provider]: body.options }), AUTO_COMPACT_UNSUPPORTED);
