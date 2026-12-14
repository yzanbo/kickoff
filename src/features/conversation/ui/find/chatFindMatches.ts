import { spansIn, type FindPattern } from "@/foundation/ui/lib/textFind";
import type { ChatEvent } from "@shared/chat/chatEvent";

/** チャットの中の検索で見つけた 1 か所（どの発言の、その中の何番目か） */
export interface ChatFindMatch {
  eventId: number;
  /** その発言の中で何番目に出てくるか（0 から） */
  nth: number;
}

/**
 * チャットの記録から、自分の発言・メインの AI の返答・メインの図（前の文 lead と最新の題名 title）で pattern を探す（記録の順。探し方は lib/textFind の findPattern で作る。画面の印と同じ照らし合わせ）。
 * 画面に描いた文ではなく記録から探すので、長いチャットでも流れをすべて描かずに数え、移れる。末尾より前の本文はコアの /texts で読んだもの
 * （正規表現をコアで流さないため）
 */
export function findMatches(events: readonly ChatEvent[], pattern: FindPattern): ChatFindMatch[] {
  if (!pattern || "error" in pattern) return [];
  // 描き直しで題名が変わることがあるので、各図のいちばん新しい題名を先に集める
  const latestTitle = new Map<string, string>();
  for (const e of events) {
    if (e.type !== "visual" || e.data.parent || (e.data.action !== "show" && e.data.action !== "update")) continue;
    const title = e.data.title?.trim();
    if (title) latestTitle.set(e.data.visual_id, title);
  }
  const matches: ChatFindMatch[] = [];
  for (const e of events) {
    if (e.type === "user" || (e.type === "text" && !e.data.parent)) {
      spansIn(e.data.text, pattern).forEach((_, nth) => matches.push({ eventId: e.id, nth }));
    } else if (e.type === "visual" && !e.data.parent && e.data.action === "show") {
      // 画面（#ev-<id> の中）は VisualLead（前の文）→ .visual-card-title（最新の題名）の順で並ぶため、同じ順で nth を振る
      let nth = 0;
      const lead = e.data.lead.trim();
      if (lead) for (const _ of spansIn(lead, pattern)) matches.push({ eventId: e.id, nth: nth++ });
      const title = latestTitle.get(e.data.visual_id);
      if (title) for (const _ of spansIn(title, pattern)) matches.push({ eventId: e.id, nth: nth++ });
    }
  }
  return matches;
}
