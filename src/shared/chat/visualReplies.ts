// コピー・書き出し・会話引き継ぎ・read_chat で使う、メイン側で成功した図の文言と図ツール呼び出し判定
import type { ChatEvent, ChatEventOf } from "./chatEvent";
import { AI_SHOW_VISUAL_TOOL } from "./indexedTools";
import {
  errorResultMatches,
  isKnownVisualTool,
  isNonVisualKnownTool,
  SHOW_VISUAL_RESULT_MARK,
  splitVisualTurns,
  UPDATE_VISUAL_RESULT_MARK,
  visualIdOf,
} from "./visualEvent";

const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** 図の前の文（lead）と題名（title）から、コピー・書き出し・引き継ぎに添える文を組み立てる */
export function visualReplyText(lead: string | null | undefined, title: string | null | undefined): string {
  const l = lead?.trim() ?? "";
  const t = title?.trim() ?? "";
  if (l && t) return `${l}\n\n（図: ${t}）`;
  if (l) return l;
  if (t) return `（図: ${t}）`;
  return "";
}

/**
 * メインエージェント側で成功した各図（新記録の visual show と、visual がない旧ターンの tool_use show_visual）の、
 * 後続の描き直しによる最新題名を反映した返答テキスト（新記録は visual イベント ID、旧記録は tool_use イベント ID → 文）。
 * サブエージェント（parent あり）と失敗記録は含めない
 */
export function mainVisualReplies(events: readonly ChatEvent[]): Map<number, string> {
  const shown: { eventId: number; visualId: string; lead: string | null; title: string | null }[] = [];
  const latestTitle = new Map<string, string>();
  const oldUses = new Map<string, { eventId: number; name: string; input: Record<string, unknown>; parent: string | undefined }>();

  for (const turn of splitVisualTurns(events)) {
    if (turn.events.some((e) => e.type === "visual")) {
      for (const e of turn.events) {
        if (e.type !== "visual" || e.data.parent) continue;
        if (e.data.action === "show") {
          const title = nonEmpty(e.data.title);
          shown.push({ eventId: e.id, visualId: e.data.visual_id, lead: nonEmpty(e.data.lead), title });
          if (title) latestTitle.set(e.data.visual_id, title);
        } else if (e.data.action === "update") {
          const title = nonEmpty(e.data.title);
          if (title) latestTitle.set(e.data.visual_id, title);
        }
      }
      continue;
    }

    for (const e of turn.events) {
      if (e.type === "tool_use" && isKnownVisualTool(e.data.name)) {
        const input = e.data.input && typeof e.data.input === "object" ? (e.data.input as Record<string, unknown>) : {};
        oldUses.set(e.data.id, { eventId: e.id, name: e.data.name, input, parent: e.data.parent });
      } else if (e.type === "tool_result" && !e.data.is_error) {
        const use = oldUses.get(e.data.tool_use_id);
        if (!use || use.parent || e.data.parent) continue;
        const id = visualIdOf(e.data.content);
        if (!id) continue;
        const title = nonEmpty(use.input.title);
        if (use.name === AI_SHOW_VISUAL_TOOL) {
          shown.push({ eventId: use.eventId, visualId: id, lead: nonEmpty(use.input.lead), title });
          if (title) latestTitle.set(id, title);
        } else if (title) {
          latestTitle.set(id, title);
        }
      }
    }
  }

  const out = new Map<number, string>();
  for (const s of shown) {
    const reply = visualReplyText(s.lead, latestTitle.get(s.visualId) ?? s.title);
    if (reply) out.set(s.eventId, reply);
  }
  return out;
}

/** 記録内の図ツール呼び出し ID（既知の show_visual / update_visual と、同一ターン内の visual 記録と照合できた未知ラッパー）の集合 */
export function visualCallIdsIn(events: readonly ChatEvent[]): Set<string> {
  const ids = new Set<string>();
  for (const turn of splitVisualTurns(events)) {
    const coreVisuals = turn.events.filter((e): e is ChatEventOf<"visual"> => e.type === "visual");
    const turnVisualIds = new Set(coreVisuals.flatMap((v) => ("visual_id" in v.data && v.data.visual_id ? [v.data.visual_id] : [])));
    const errors = coreVisuals.flatMap((v) => (v.data.action === "error" ? [v.data.error] : []));
    const candidates = new Map<string, { content: string; is_error: boolean } | null>();

    for (const e of turn.events) {
      if (e.type === "tool_use") {
        if (isKnownVisualTool(e.data.name)) ids.add(e.data.id);
        else if (coreVisuals.length > 0 && !isNonVisualKnownTool(e.data.name)) candidates.set(e.data.id, null);
      } else if (e.type === "tool_result" && candidates.has(e.data.tool_use_id)) {
        candidates.set(e.data.tool_use_id, e.data);
      }
    }

    for (const [callId, result] of candidates) {
      if (!result) continue;
      const vid = visualIdOf(result.content);
      const ok = !result.is_error && ((vid !== null && turnVisualIds.has(vid)) || result.content.includes(SHOW_VISUAL_RESULT_MARK) || result.content.includes(UPDATE_VISUAL_RESULT_MARK));
      const err = errors.some((msg) => errorResultMatches(result.content, msg));
      if (ok || err) ids.add(callId);
    }
  }
  return ids;
}
