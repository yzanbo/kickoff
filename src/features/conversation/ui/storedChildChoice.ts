// 新しい子チャットで選び直したもの（AI・会話を引き継ぐか）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";

/** 選び直したものだけを持つ（省いた項目は初めの値 = AI は親と同じ・会話は引き継ぐ） */
export interface ChildChoice {
  provider?: ProviderId;
  inherit?: boolean;
}

export const NO_CHILD_CHOICE: ChildChoice = Object.freeze({});

/** 残しておいた選択（オブジェクトでなければ undefined = 初めの値。知らない AI・真偽値でない値は省く） */
export function parseChildChoice(value: unknown): ChildChoice | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const provider = PROVIDER_IDS.find((id) => id === v.provider);
  return { ...(provider ? { provider } : {}), ...(typeof v.inherit === "boolean" ? { inherit: v.inherit } : {}) };
}
