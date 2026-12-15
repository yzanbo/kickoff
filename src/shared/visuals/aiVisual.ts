// チャットの AI が返答の中に描く図（kickoff_chat の visual_guide・show_visual・update_visual）の、コア・画面・スマホで共有する名前・形・決まり。
// 新しい記録はコアの MCP ハンドラが chat_events に直接残す visual イベントを正にし、それがない過去のターンはツールの呼び出しと結果から組み立てる
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { isVisualId, isVisualKind, splitVisualTurns, VISUAL_KINDS, visualIdLine, visualIdOf, type VisualKind } from "@shared/chat/visualEvent";
import { isKnownVisualTool } from "./visualTimeline";

/** 図の書き方の説明を読むツールの名前 */
export const AI_VISUAL_GUIDE_TOOL = "mcp__kickoff_chat__visual_guide";
/** 図を描く・描き直すツールの名前（記録の索引と書いている間の表示が chat で同じ名前を使う） */
export { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL };

/** 図の種類（SVG・HTML（スクリプトと決めた CDN のライブラリを使える）・Mermaid） */
export { VISUAL_KINDS, type VisualKind };
export const VISUAL_KIND_LABELS: Record<VisualKind, string> = { svg: "SVG", html: "HTML", mermaid: "Mermaid" };

/** 書き方の説明の種類（visual_guide の topic） */
export const VISUAL_GUIDE_TOPICS = ["diagram", "chart", "mockup", "interactive", "math"] as const;
export type VisualGuideTopic = (typeof VISUAL_GUIDE_TOPICS)[number];

/** 図の中身（code）の長さの上限（文字） */
export const VISUAL_CODE_MAX = 200_000;
/** 失敗時に記録へ残す code の上限（文字） */
export const VISUAL_ERROR_CODE_MAX = 20_000;
/** 図の題名の長さの上限 */
export const VISUAL_TITLE_MAX = 100;
/** 図の前の文（lead）の長さの上限（文字） */
export const VISUAL_LEAD_MAX = 2_000;

/** HTML の図がライブラリを読んでよい所（ほかへの通信は CSP で止める） */
export const VISUAL_CDN_ORIGINS = ["https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com", "https://esm.sh"] as const;

/**
 * 図の中で使えるテーマの色などの変数（画面がいまのテーマの値を入れ、テーマを変えたらその場で変える）。
 * 地 bg・一段明るい地 surface・文字 text・薄い文字 muted・線 border・強調 accent とその上の文字 accent-text・危険 danger・グラフの色 chart-1〜6・文字の種類 font / mono・角 radius
 */
export const VISUAL_THEME_VARS = [
  "--vis-bg",
  "--vis-surface",
  "--vis-text",
  "--vis-muted",
  "--vis-border",
  "--vis-accent",
  "--vis-accent-text",
  "--vis-danger",
  "--vis-chart-1",
  "--vis-chart-2",
  "--vis-chart-3",
  "--vis-chart-4",
  "--vis-chart-5",
  "--vis-chart-6",
  "--vis-font",
  "--vis-mono",
  "--vis-radius",
] as const;

/** show_visual の引数 */
export interface ShowVisualInput {
  kind: VisualKind;
  code: string;
  title?: string;
  /** 図のすぐ上に返答の文として出す、図の前の文（Markdown） */
  lead: string;
}

/** update_visual の引数（visual_id は show_visual が返した ID。title を省くと前の題名のまま） */
export interface UpdateVisualInput {
  visual_id: string;
  code: string;
  title?: string;
}

/** 図の ID の形・結果の ID 行の読み書き */
export { isVisualId, visualIdLine, visualIdOf };

/** コア記録の図イベントの識別キー（shownBy / updatedBy で tool_use の呼び出し ID と区別する） */
const visualEventKey = (eventId: number) => `visual:${eventId}`;

/** `visual:<eventId>` から記録の ID を取り出す（過去チャットの tool_use 呼び出し ID は null） */
export function visualEventIdOf(key: string): number | null {
  const m = /^visual:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** 描いた図（記録から組み立てた、いちばん新しい中身） */
export interface ChatVisual {
  id: string;
  kind: VisualKind;
  code: string;
  title: string | null;
  /**
   * 図のすぐ上に返答の文として出す、図の前の文（Markdown。null = なし（lead を足す前の記録））。
   * AI は図を先にまとめて描き、図の前の説明を返答の文にせず考えの中に書きがちなので、呼び出しに入れさせて図の上に出す
   */
  lead: string | null;
  /** 描いた印（新記録は `visual:<eventId>`、過去チャットは tool_use の呼び出し ID） */
  shownBy: string;
  /** 描き直した印（古い順。新記録は `visual:<eventId>`、過去チャットは tool_use の呼び出し ID） */
  updatedBy: string[];
}

const textOf = (v: unknown) => (typeof v === "string" ? v : null);

const cleanTitle = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * 記録から描いた図を組み立てる（図の ID → 中身）。
 * ターン（result 区切り）ごとに `visual` イベントがあればそれを正とし、ない過去のターンは `tool_use` / `tool_result` から組み立てる。
 * `update_visual` は成功したものだけを前に描いた図に重ねる（過去の図に対する新記録の描き直しにも対応する）。サブエージェントの呼び出しも数える
 */
export function collectVisuals(events: readonly ChatEvent[]): Map<string, ChatVisual> {
  const uses = new Map<string, { name: string; input: Record<string, unknown> }>();
  const visuals = new Map<string, ChatVisual>();
  for (const turn of splitVisualTurns(events)) {
    const coreEvents = turn.events.filter((e): e is ChatEventOf<"visual"> => e.type === "visual");
    if (coreEvents.length > 0) {
      for (const e of coreEvents) {
        const d = e.data;
        if (d.action === "show") {
          visuals.set(d.visual_id, { id: d.visual_id, kind: d.kind, code: d.code, title: cleanTitle(d.title), lead: d.lead.trim() || null, shownBy: visualEventKey(e.id), updatedBy: [] });
        } else if (d.action === "update") {
          const shown = visuals.get(d.visual_id);
          if (!shown) continue;
          visuals.set(d.visual_id, { ...shown, code: d.code, title: cleanTitle(d.title) ?? shown.title, updatedBy: [...shown.updatedBy, visualEventKey(e.id)] });
        }
      }
      continue;
    }
    for (const e of turn.events) {
      if (e.type === "tool_use" && isKnownVisualTool(e.data.name)) {
        const input = e.data.input && typeof e.data.input === "object" ? (e.data.input as Record<string, unknown>) : {};
        uses.set(e.data.id, { name: e.data.name, input });
        continue;
      }
      if (e.type !== "tool_result" || e.data.is_error) continue;
      const use = uses.get(e.data.tool_use_id);
      if (!use) continue;
      const id = visualIdOf(e.data.content);
      const code = textOf(use.input.code);
      if (!id || code === null) continue;
      if (use.name === AI_SHOW_VISUAL_TOOL) {
        if (!isVisualKind(use.input.kind)) continue;
        visuals.set(id, { id, kind: use.input.kind, code, title: cleanTitle(use.input.title), lead: textOf(use.input.lead)?.trim() || null, shownBy: e.data.tool_use_id, updatedBy: [] });
      } else {
        const shown = visuals.get(id);
        if (!shown) continue;
        visuals.set(id, { ...shown, code, title: cleanTitle(use.input.title) ?? shown.title, updatedBy: [...shown.updatedBy, e.data.tool_use_id] });
      }
    }
  }
  return visuals;
}

/** 記録の行に出す文（「構成図（SVG）」） */
export function describeVisual(input: Record<string, unknown>): string {
  const title = textOf(input.title)?.trim();
  const kind = isVisualKind(input.kind) ? VISUAL_KIND_LABELS[input.kind] : null;
  return [title, kind ? `（${kind}）` : ""].filter(Boolean).join("");
}

/** 図の描き直しの 1 行に出す文（PC・スマホ共通） */
export function visualUpdatedText(title: string | null | undefined): string {
  return `${title ? `「${title}」` : "図"}を描き直しました`;
}

/** 図を描けなかった／描き直せなかったときの文（PC・スマホ共通） */
export function visualFailedText(action: "show" | "update", error?: string): string {
  return `${action === "update" ? "図を描き直せませんでした" : "図を描けませんでした"}${error ? `: ${error}` : ""}`;
}
