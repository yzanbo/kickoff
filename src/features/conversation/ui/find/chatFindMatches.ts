import { spansIn, type FindPattern } from "@/foundation/ui/lib/textFind";
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { planVisualBindings } from "@shared/chat/visualTimeline";

/** チャットの中の検索で見つけた 1 か所（どの発言の、その中の何番目か。図では前の文と題名を分ける） */
export interface ChatFindMatch {
  eventId: number;
  /** その発言（図では part の領域）の中で何番目に出てくるか（0 から） */
  nth: number;
  part?: "lead" | "title";
}

export interface FindMatchesOptions {
  /** 作業中でまだタイムラインに描かれていない未紐づけ図（visual の show の記録 ID）を除外する */
  hiddenVisualIds?: ReadonlySet<number>;
}

/** 作業中の末尾ターンにあり、まだ呼び出しと結びついていないため画面に未描画のメイン図（show）の記録 ID を集める */
export function hiddenUnboundVisualIds(events: readonly ChatEvent[]): ReadonlySet<number> {
  let lastResult = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === "result") {
      lastResult = i;
      break;
    }
  }
  const trailing = events.slice(lastResult + 1);
  const pendingShows = trailing.filter(
    (e): e is ChatEventOf<"visual"> => e.type === "visual" && e.data.action === "show" && !e.data.parent,
  );
  if (pendingShows.length === 0) return new Set();
  const plan = planVisualBindings(trailing);
  const boundIds = new Set([...plan.byCallId.values()].map((v) => v.id));
  return new Set(pendingShows.filter((v) => !boundIds.has(v.id)).map((v) => v.id));
}

/**
 * チャットの記録から、自分の発言・メインの AI の返答・メインの図（前の文 lead と最新の題名 title）で pattern を探す（記録の順。探し方は lib/textFind の findPattern で作る。画面の印と同じ照らし合わせ）。
 * 画面に描いた文ではなく記録から探すので、長いチャットでも流れをすべて描かずに数え、移れる。末尾より前の本文はコアの /texts で読んだもの
 * （正規表現をコアで流さないため）
 */
export function findMatches(events: readonly ChatEvent[], pattern: FindPattern, opts: FindMatchesOptions = {}): ChatFindMatch[] {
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
      if (opts.hiddenVisualIds?.has(e.id)) continue;
      // 前の文（VisualLead）内の Markdown 装飾差が題名側の nth へ波及しないよう、領域ごとに 0 から数える
      const lead = e.data.lead.trim();
      if (lead) {
        let nth = 0;
        for (const _ of spansIn(lead, pattern)) matches.push({ eventId: e.id, nth: nth++, part: "lead" });
      }
      const title = latestTitle.get(e.data.visual_id);
      if (title) {
        let nth = 0;
        for (const _ of spansIn(title, pattern)) matches.push({ eventId: e.id, nth: nth++, part: "title" });
      }
    }
  }
  return matches;
}
