// AI の取り決め（プロジェクトごとの AI のチャットの既定・AI ごとの使用状況・1 回だけ聞く頼み。ルートは src/features/ai/core/routes/aiDefaults.ts・usage.ts・ask.ts）
import { route, type Contract } from "@shared/foundation/contract";
import type { ChatDefaultsPatch, EffortLevel, ProviderId } from "@shared/settings/types";
import type { ProjectAiDefaults } from "./chatOptions";
import type { ModelOption, ProviderAskDefault } from "./types";
import type { ProviderUsage } from "./usage";

/** プロジェクトのその AI の既定を書く本文（options は書いた項目だけ。空ならその AI の既定を消す = すべてアプリの設定に従う） */
export interface ProjectAiDefaultsBody {
  provider: ProviderId;
  options: ChatDefaultsPatch;
}

/** 1 回だけ聞く頼みに渡す文の上限（字。入力欄の要約は超えたら断り、ノートの要約は超えた分を切る） */
export const ASK_TEXT_MAX_CHARS = 60_000;
/** 「〇〇の指示」（要約の指示など）の上限（字） */
export const ASK_INSTRUCTION_MAX_CHARS = 500;

export const aiDefaultsContract = {
  /** プロジェクトの AI ごとのチャットの既定（書いていない AI・項目はアプリの設定に従う） */
  "GET /api/projects/:projectId/ai-defaults": route<never, ProjectAiDefaults>(),
  /** その AI の既定を置き換える（置き換えたあとの AI ごとの既定） */
  "PUT /api/projects/:projectId/ai-defaults": route<ProjectAiDefaultsBody, ProjectAiDefaults>(),
} as const satisfies Contract;

/** 使用状況を取り直す本文（provider を省けばすべての AI。force を省けば間を空けずに取り直す = 「更新」） */
export interface UsageRefreshBody {
  provider?: ProviderId;
  force?: boolean;
}

export const usageContract = {
  /** AI ごとの使用状況（provider を渡せばその AI の分だけ。ほかの AI の取得を待たない。1 分以内はとっておいた値） */
  "GET /api/usage": route<never, ProviderUsage[], { provider?: ProviderId }>(),
  /** 取り直した使用状況（provider を渡せばその AI の分だけ） */
  "POST /api/usage/refresh": route<UsageRefreshBody, ProviderUsage[]>(),
} as const satisfies Contract;

/** 1 回だけ聞ける AI（名前の付いた物で返す。あとで項目を足しても古いスマホのアプリが壊れない） */
export interface AskableProvider {
  id: ProviderId;
  label: string;
}

/** 入力欄の文を要約する本文 */
export interface DraftSummaryBody {
  text: string;
  /** 省けば軽いモデル・null は AI の既定のモデル・文字列はそのモデル */
  model_id?: string | null;
  /** 省いても null（AI の既定の深さ）として聞く */
  effort?: EffortLevel | null;
  /** 「要約の指示」（省けば付けない） */
  instruction?: string;
}

export interface DraftSummaryResult {
  summary: string;
}

/** 1 回だけ聞く頼み（端末からも呼ぶので access: "device"。頼み文はコアだけが持ち、目的ごとのルートにする） */
export const aiAskContract = {
  /** 1 回だけ聞ける AI */
  "GET /api/providers/askable": route<never, AskableProvider[]>({ access: "device" }),
  /** チャット欄・1 回だけ聞くときに選べるモデル */
  "GET /api/providers/:providerId/models": route<never, ModelOption[]>({ access: "device" }),
  /** 1 回だけ聞くときに既定で使うモデルと推論の深さ（ask に対応しない AI は空の項目） */
  "GET /api/providers/:providerId/ask-default": route<never, ProviderAskDefault>({ access: "device" }),
  /** 入力欄の文を要約する（AI の失敗・時間切れ・空の答えは 400） */
  "POST /api/providers/:providerId/draft-summary": route<DraftSummaryBody, DraftSummaryResult>({ access: "device" }),
} as const satisfies Contract;
