// 会話の区切り（作業場所を移した・AI を切り替えた）。区切りより前の発言へはファイルを戻せない（ファイルの控えは、元の作業場所・元の AI の会話にあるため）。
// 巻き戻し・分岐は区切りより前でもでき、会話は記録で引き継ぐ（chat の continuation.ts）。コアの断る文と画面のボタンの理由で同じ文を使う
import type { ChatEvent } from "./chatEvent";

/** 区切りの記録の種類（前にある方を先に見る） */
export const BOUNDARY_EVENTS = ["workplace_moved", "provider_switched"] as const;
export type BoundaryEvent = (typeof BOUNDARY_EVENTS)[number];

/** 区切りの記録か */
export const isBoundaryEvent = (e: ChatEvent): e is Extract<ChatEvent, { type: BoundaryEvent }> => (BOUNDARY_EVENTS as readonly string[]).includes(e.type);

/** 区切りより前の発言でファイルを戻せないときの文 */
export const FILES_LOCKED_LABELS: Record<BoundaryEvent, string> = {
  workplace_moved: "作業場所を移す前の発言なので、ファイルは戻せません",
  provider_switched: "AI を切り替える前の発言なので、ファイルは戻せません",
};

/** その記録より後にある区切りの種類（作業場所の移動を先に見る。なければ null） */
export function boundaryAfter(events: readonly ChatEvent[], eventId: number): BoundaryEvent | null {
  return BOUNDARY_EVENTS.find((type) => events.some((e) => e.type === type && e.id > eventId)) ?? null;
}

/** その記録より後に区切りがあれば、ファイルを戻すのを断る文（なければ null） */
export function filesLockedBefore(events: readonly ChatEvent[], eventId: number): string | null {
  const boundary = boundaryAfter(events, eventId);
  return boundary ? FILES_LOCKED_LABELS[boundary] : null;
}

/** 会話を記録で引き継いだ印（押せる小さなラベルなのでチップ）の名前と、文だけで出すところ（スマホ・活動の行）の文 */
export const TRANSCRIPT_HANDOFF_LABEL = "記録で引き継ぎ";
export const TRANSCRIPT_HANDOFF_LINE = "ここまでの会話を記録で引き継ぎました";
