// 新しい子チャットで選び直したもの（AI・会話を引き継ぐか）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import { isRecord } from "@shared/foundation/record";

/** 選び直したものだけを持つ（省いた項目は初めの値 = AI は親と同じ・会話は引き継ぐ） */
export interface ChildChoice {
  provider?: ProviderId;
  inherit?: boolean;
}

export const NO_CHILD_CHOICE: ChildChoice = Object.freeze({});

/** 残しておいた選択（オブジェクトでなければ undefined = 初めの値。知らない AI・真偽値でない値は省く） */
export function parseChildChoice(value: unknown): ChildChoice | undefined {
  if (!isRecord(value)) return undefined;
  const provider = PROVIDER_IDS.find((id) => id === value.provider);
  return { ...(provider ? { provider } : {}), ...(typeof value.inherit === "boolean" ? { inherit: value.inherit } : {}) };
}
