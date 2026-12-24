// スマホのチャットの画面に出す行（縦 1 列。メインエージェントの発言・ツールの 1 行・終わり。サブエージェントの中身は出さない）。
// 記録（ChatEvent）を持ち、本体の知らせ（chat_event・chat_events_deleted・chat_delta）でその場で直す。純粋な関数でテストする
import type { ChatEvent, ChatEventOf, TurnEndStatus } from "@shared/chat/chatEvent";
import type { ProviderId } from "@shared/settings/types";
import type { BusEvent } from "@shared/foundation/contract";
import { AI_SHOW_VISUAL_TOOL, collectVisuals, visualFailedText, visualIdOf, visualUpdatedText, type ChatVisual } from "@shared/visuals/aiVisual";
import { isKnownVisualTool, planVisualBindings } from "@shared/visuals/visualTimeline";
import { workplaceMoveLine } from "@shared/workplaceMove/workplaceMoves";
import { TRANSCRIPT_HANDOFF_LINE } from "@shared/chat/boundaries";
import { providerAtEvent, providerBoundaries, providerSwitchLine } from "@shared/providerSwitch/providerSwitch";
import { createToolText } from "@shared/chat/toolText";
import { denyReasonText, hasDenyReason } from "@shared/chat/denyReason";
import { proposalNoteOf } from "@shared/tasks/tools";
import { AI_TOOL_VIEWS } from "@/app/shared/aiToolViews";
import { hasMath } from "./richPages";

export type TimelineItem =
  | { kind: "user"; id: number; text: string; note: string | null }
  /** math: 数式を含む（WebView で描く） */
  | { kind: "assistant"; id: number; text: string; math: boolean; provider?: ProviderId }
  /** AI が描いた図（いちばん新しい中身。書いている途中・失敗なら visual が null で text に様子） */
  | { kind: "visual"; id: number; visual: ChatVisual | null; text: string; failed?: true; unknownOwner?: true }
  /** note: 行の下に添える文（AI が出したタスクの確かめは、押す場所。スマホには押すカードを出さない） */
  | { kind: "tool"; id: number; name: string; summary: string; state: "running" | "ok" | "error"; note?: string }
  /** 自分が答えた内容（label: 吹き出しの上のバッジ。「質問への回答」か「拒否の理由」） */
  | { kind: "answer"; id: number; label: string; text: string }
  /** completed: 最後まで終わった作業（子チャットでは、その最後の返答を親チャットに渡せる） */
  | { kind: "end"; id: number; status: string; text: string | null; completed: boolean }
  /** 子チャットのカード（id は子チャットの ID。聞いた記録の区切りの下に withChildCards が入れる） */
  | { kind: "child"; id: number }
  | { kind: "notice"; id: number; text: string; failed?: true; unknownOwner?: true };

/** 記録を足す（同じ ID は後から届いたもので置き換え、ID の順に並べる） */
export function mergeEvents(current: readonly ChatEvent[], incoming: readonly ChatEvent[]): ChatEvent[] {
  if (incoming.length === 0) return current as ChatEvent[];
  const byId = new Map(current.map((e) => [e.id, e]));
  for (const e of incoming) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** つなぎ直したときの ?after= の応答を当てる（基準より後の記録は足し、それ以前の更新済み記録は今持っている同じ ID だけを差し替える） */
export function mergeAfterEvents(current: readonly ChatEvent[], incoming: readonly ChatEvent[], afterId = current.at(-1)?.id ?? 0): ChatEvent[] {
  if (incoming.length === 0) return current as ChatEvent[];
  const byId = new Map(current.map((e) => [e.id, e]));
  let changed = false;
  for (const e of incoming) {
    if (e.id <= afterId && !byId.has(e.id)) continue;
    const prev = byId.get(e.id);
    if (prev && JSON.stringify(prev.data) === JSON.stringify(e.data)) continue;
    byId.set(e.id, e);
    changed = true;
  }
  return changed ? [...byId.values()].sort((a, b) => a.id - b.id) : (current as ChatEvent[]);
}

/**
 * そのチャットの記録への本体の知らせを当てる（関係のない知らせなら同じ配列を返す）。
 * 本体は前の記録の書き換えも同じ知らせで送る。持っている先頭より古く、持っていない記録は足さない
 * （先頭の ID から［前を読む］を始めるので、足すと間の記録が抜ける。前を読んだときに新しい中身で届く）
 */
export function applyEventToLog(events: readonly ChatEvent[], chatId: number, e: BusEvent): ChatEvent[] {
  if (e.type === "chat_event" && e.event.chat_id === chatId) {
    if (events.length > 0 && e.event.id < events[0].id) return events as ChatEvent[];
    return mergeEvents(events, [e.event]);
  }
  if (e.type === "chat_events_deleted" && e.chat_id === chatId) return events.filter((x) => x.id < e.from_event_id);
  return events as ChatEvent[];
}

/** ツールの名前と 1 行の説明（デスクトップと同じ表と決まり） */
export const toolText = createToolText(AI_TOOL_VIEWS);

const TURN_END_LABELS: Record<TurnEndStatus, string> = { completed: "終わりました", failed: "失敗しました", cancelled: "止めました" };

/** コア記録の visual イベント（show / update / error）からスマホのタイムライン行を作る */
function visualItemFromEvent(v: ChatEventOf<"visual">, visuals: ReadonlyMap<string, ChatVisual>, unknownOwner?: true): Extract<TimelineItem, { kind: "visual" | "notice" }> {
  const d = v.data;
  const unknown = unknownOwner ? { unknownOwner: true as const } : {};
  if (d.action === "error") {
    return { kind: "visual", id: v.id, visual: null, text: visualFailedText(d.tool, d.error), failed: true, ...unknown };
  }
  if (d.action === "update") {
    // 直近 60 件の範囲外にある図の描き直しでも、コア記録に保存した確定済みの題名を使って表示する
    const title = visuals.get(d.visual_id)?.title ?? d.title ?? null;
    return { kind: "notice", id: v.id, text: visualUpdatedText(title), ...unknown };
  }
  const visual = visuals.get(d.visual_id);
  if (!visual) return { kind: "visual", id: v.id, visual: null, text: visualFailedText("show"), failed: true, ...unknown };
  return { kind: "visual", id: v.id, visual, text: "図を描いています…", ...unknown };
}

/** 記録から画面の行を作る（サブエージェントの中の発言・ツール・思考・セッションの始まり・サブエージェントの図は出さない） */
export function timelineOf(events: readonly ChatEvent[], currentProvider?: ProviderId): TimelineItem[] {
  const items: TimelineItem[] = [];
  // 呼び出し ID → 行と、ツールの名前と入力（結果が届いたときに添える文を決めるため。確かめはなくした種類なら添えない）
  const tools = new Map<string, { item: Extract<TimelineItem, { kind: "tool" }>; name: string; input: Record<string, unknown> }>();
  // AI が描いた図（描いた呼び出しの位置に、いちばん新しい中身で出す。描き直しの位置は 1 行のお知らせ）
  const visuals = collectVisuals(events);
  const visualPlan = planVisualBindings(events);
  const visualCalls = new Map<string, Extract<TimelineItem, { kind: "visual" | "notice" }>>();
  const boundaries = providerBoundaries(events);
  for (const e of events) {
    switch (e.type) {
      case "user": {
        const d = e.data;
        const note = d.pre_compact ? "圧縮前指示" : d.post_compact ? "圧縮後指示" : d.handoff_from ? `「${d.handoff_from.title}」から` : d.workplace_continuation ? "作業場所を移したあとの続き（AI の予約）" : null;
        items.push({ kind: "user", id: e.id, text: d.text, note });
        break;
      }
      case "text":
        if (!e.data.parent && e.data.text.trim()) items.push({ kind: "assistant", id: e.id, text: e.data.text, math: hasMath(e.data.text), ...(currentProvider ? { provider: providerAtEvent(boundaries, e.id, currentProvider) } : {}) });
        break;
      case "tool_use": {
        const bound = visualPlan.byCallId.get(e.data.id);
        if (bound) {
          // サブエージェントの図はスマホには詳細画面がないため出さない
          if (!e.data.parent && !bound.data.parent) items.push(visualItemFromEvent(bound, visuals));
          break;
        }
        if (!e.data.parent && isKnownVisualTool(e.data.name)) {
          const item =
            e.data.name === AI_SHOW_VISUAL_TOOL
              ? { kind: "visual" as const, id: e.id, visual: null, text: "図を描いています…" }
              : { kind: "notice" as const, id: e.id, text: "図を描き直しています…" };
          visualCalls.set(e.data.id, item);
          items.push(item);
        } else if (!e.data.parent) {
          const input = (e.data.input ?? {}) as Record<string, unknown>;
          const item = { kind: "tool" as const, id: e.id, name: toolText.toolLabel(e.data.name), summary: toolText.describeToolInput(e.data.name, input).replace(/\s+/g, " ").trim(), state: "running" as const };
          tools.set(e.data.id, { item, name: e.data.name, input });
          items.push(item);
        }
        break;
      }
      case "tool_result": {
        const tool = tools.get(e.data.tool_use_id);
        if (tool) {
          tool.item.state = e.data.is_error ? "error" : "ok";
          const note = proposalNoteOf(tool.name, tool.input, e.data);
          if (note !== null) tool.item.note = note;
        }
        const drawn = visualCalls.get(e.data.tool_use_id);
        if (drawn) {
          visualCalls.delete(e.data.tool_use_id);
          const visual = visuals.get(visualIdOf(e.data.content) ?? "");
          if (e.data.is_error || !visual) {
            drawn.text = visualFailedText(drawn.kind === "visual" ? "show" : "update");
            drawn.failed = true;
          } else if (drawn.kind === "visual") {
            drawn.visual = visual;
          } else {
            drawn.text = visualUpdatedText(visual.title);
          }
        }
        break;
      }
      case "approval_resolved":
        if (e.data.action === "answer") {
          const text = Object.entries(e.data.answers)
            .map(([q, a]) => `${q}: ${Array.isArray(a) ? a.join("、") : a}`)
            .join("\n");
          items.push({ kind: "answer", id: e.id, label: "質問への回答", text });
        } else if (hasDenyReason(e.data)) {
          // 承認を拒否したときに書いた理由も、自分の言葉として出す（理由なしの拒否は出さない）
          items.push({ kind: "answer", id: e.id, label: "拒否の理由", text: denyReasonText(e.data) });
        }
        break;
      case "result":
        for (const item of visualCalls.values()) {
          item.text = item.kind === "visual" ? "図の描画を中断しました" : "図の描き直しを中断しました";
        }
        visualCalls.clear();
        for (const v of visualPlan.fallbackBeforeResult.get(e.id) ?? []) {
          items.push(visualItemFromEvent(v, visuals, true));
        }
        items.push({ kind: "end", id: e.id, status: TURN_END_LABELS[e.data.status], text: e.data.status === "failed" ? (e.data.text ?? null) : null, completed: e.data.status === "completed" });
        break;
      case "error":
        items.push({ kind: "notice", id: e.id, text: e.data.message });
        break;
      case "notice":
        items.push({ kind: "notice", id: e.id, text: e.data.message });
        break;
      case "compact":
        items.push({ kind: "notice", id: e.id, text: e.data.trigger === "auto" ? "会話を自動で圧縮しました" : "会話を圧縮しました" });
        break;
      case "context_cleared":
        items.push({ kind: "notice", id: e.id, text: "コンテキストを消去しました" });
        break;
      case "provider_switched":
        items.push({ kind: "notice", id: e.id, text: providerSwitchLine(e.data) });
        break;
      case "workplace_moved":
        // 作業場所を移した区切り
        items.push({ kind: "notice", id: e.id, text: workplaceMoveLine(e.data) });
        break;
      case "transcript_handoff":
        // 会話を記録で引き継いだところ（渡した中身はパソコンのチップで見る）
        items.push({ kind: "notice", id: e.id, text: TRANSCRIPT_HANDOFF_LINE });
        break;
      default:
        break;
    }
  }
  return items;
}

/** いちばん新しい記録の ID（つなぎ直したときに ?after= で抜けた分だけ取る。なければ null） */
export const lastEventId = (events: readonly ChatEvent[]): number | null => events.at(-1)?.id ?? null;
