// チャットのプロジェクトの信頼と、作業場所で見つけた AI の設定の読み方（純粋。画面は chat/useChatTrust.ts）
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatTrust } from "@shared/projectTrust/contract";

export const applyTrustEvent = (v: ChatTrust | null, chatId: number, e: BusEvent): ChatTrust | null => {
  if (v === null) return v;
  if (e.type === "project_trust" && v.trust.project_id === e.trust.project_id) return { ...v, trust: e.trust };
  // 作業の MCP の様子（止めて始めたもの = 信頼の確かめの「止めて始めました」）
  if (e.type === "chat_mcps" && e.chat_id === chatId) return { ...v, stopped: e.stopped, servers: e.servers };
  return v;
};

/** 変わったら読み直すもの: 作業中か（AI が設定を書き足すことがある）・作業場所（予約した作業場所へ移ると、移った先の確かめが要る。本体は null） */
export const trustDeps = (running: boolean, folder: string | null | undefined): (boolean | string | null)[] => [running, folder ?? null];
