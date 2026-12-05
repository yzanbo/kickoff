// 会話の区切り（作業場所を移した・AI を切り替えた）。巻き戻し・分岐は区切りより前でもでき、会話は記録で引き継ぐ（chat の continuation.ts）。
// ファイルも区切りより前へ戻せる（Kickoff の控えは作業場所ごとにあり、AI によらない）
import type { ChatEvent } from "./chatEvent";

/** 区切りの記録の種類（前にある方を先に見る） */
export const BOUNDARY_EVENTS = ["workplace_moved", "provider_switched"] as const;
export type BoundaryEvent = (typeof BOUNDARY_EVENTS)[number];

/** 区切りの記録か */
export const isBoundaryEvent = (e: ChatEvent): e is Extract<ChatEvent, { type: BoundaryEvent }> => (BOUNDARY_EVENTS as readonly string[]).includes(e.type);

/** 会話を記録で引き継いだ印（押せる小さなラベルなのでチップ）の名前と、文だけで出すところ（スマホ・活動の行）の文 */
export const TRANSCRIPT_HANDOFF_LABEL = "記録で引き継ぎ";
export const TRANSCRIPT_HANDOFF_LINE = "ここまでの会話を記録で引き継ぎました";
