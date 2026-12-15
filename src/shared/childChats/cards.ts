// 子チャットのカード用の要約（親の流れの中のカードに出すもの。コアが子チャットの記録の終わりから作り、パソコンの画面とスマホが同じものを読む）
import { providerCan } from "@shared/ai/providers";
import type { TurnEffort } from "@shared/ai/runSpec";
import type { ChatEvent, HandoffVia } from "@shared/chat/chatEvent";
import { lastReplyOfTurn } from "@shared/chat/handoff";
import type { Chat } from "@shared/chat/types";
import { latestTurnRuntime } from "@shared/chat/turnRuntime";
import { excerptLine } from "@shared/foundation/text/truncate";

/** 返答の書き出しの長さの上限（カードの 2 行目は 1 行に切って出す。乗せたときに読める分だけ残す） */
export const CARD_EXCERPT_MAX = 400;
/** いまの動きに残すツールの引数の、文字の値 1 つの長さの上限（書き込む中身などを配らない） */
const ACTIVITY_VALUE_MAX = 300;

/** 作業中のいまの動き（いちばん新しいツールの呼び出し。input は文字・数・真偽の値だけを短くしたもの。文にするのは画面の toolText） */
export interface CardActivity {
  name: string;
  input: Record<string, string | number | boolean>;
}

/** 実際に動いた値（いちばん新しいセッションの始まりで AI が知らせたもの。知らせなかった項目は null） */
export interface CardRuntime {
  model: string | null;
  effort: string | null;
  permission_mode: string | null;
}

/**
 * 子チャットのカード用の要約。チャットの行（名前・状態・AI・選んだモデルなど）と回答待ちの依頼は画面がもう持っているので、
 * ここには子チャットの記録を読まないと分からないものだけを入れる
 */
export interface ChildCard {
  chat_id: number;
  parent_chat_id: number;
  /** 作業中のいまの動き（作業中でない・まだツールを呼んでいなければ null） */
  activity: CardActivity | null;
  /** いちばん新しい、返答のある最後まで終わった作業（turn_event_id: その作業の終わりの記録。excerpt: 最後の返答の書き出し） */
  reply: { turn_event_id: number; excerpt: string } | null;
  /**
   * いちばん新しく親へ渡した記録（まだ渡していなければ null）。parent_event_id: 渡した文の、親の発言
   * （入力欄に入れてまだ送っていない・送信待ちにあるうちは null）
   */
  handed: { turn_event_id: number; via: HandoffVia; at: string; parent_event_id: number | null } | null;
  /** 失敗で止まっているときの理由（失敗でなければ null） */
  failure: string | null;
  /** 最後に動いた時刻（記録がまだなければ null） */
  last_activity_at: string | null;
  runtime: CardRuntime | null;
  /** いちばん新しい作業の推論の深さ（実際の値と予定。実際の値を知らせない AI・記録がなければ null） */
  effort: TurnEffort | null;
  /** 始めたときのお知らせ（会話を引き継いだか。なければ null） */
  origin_note: string | null;
  /** 聞いたときに親の会話から選んだ文（最初の発言の頭の引用の書き出し。選ばずに作ったなら null） */
  quote: string | null;
  /** AI が作った世代（利用者が作ったものは 0） */
  ai_generation: number;
}

/** ゴミ箱にある子チャット（ゴミ箱にある間、親の流れに「削除しました · 戻す」の 1 行を出す） */
export interface TrashedChildCard {
  chat_id: number;
  title: string;
  parent_event_id: number | null;
  /** 戻すときのゴミ箱の行の ID */
  trash_id: string;
}

/** 親チャットの、直接の子チャットのカード用の要約（GET /api/chats/:chatId/child-cards） */
export interface ChildCardsResponse {
  cards: ChildCard[];
  trashed: TrashedChildCard[];
}

/** 文の書き出し（空白をまとめて 1 行にし、上限で切る） */
export function excerptOf(text: string, max = CARD_EXCERPT_MAX): string {
  return excerptLine(text, max);
}

/** ツールの引数を、文にするのに要る軽い形にする（文字・数・真偽の値だけ。長い文字は切る） */
function slimInput(input: unknown): CardActivity["input"] {
  const out: CardActivity["input"] = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string") out[key] = value.length > ACTIVITY_VALUE_MAX ? `${value.slice(0, ACTIVITY_VALUE_MAX)}…` : value;
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}

/** 要約を作る材料（記録はコアが子チャットの終わりのほうだけを読んで渡す） */
export interface ChildCardSource {
  chat: Pick<Chat, "id" | "status" | "error" | "provider">;
  /** 終わりのほうの、メインエージェントの記録（古い順。直近のいくつかの作業の分） */
  tail: readonly ChatEvent[];
  /** いちばん新しい、親へ渡した記録 */
  handoff: ChatEvent | null;
  /** その渡した文の、親の発言の ID（まだ発言になっていなければ null） */
  handedEventId: number | null;
  /** 作業ごとの実行値（モデル・推論の深さ）を束ねるための記録（古い順。user・init・effort・result・provider_switched） */
  runtimeEvents: readonly ChatEvent[];
  /** 最初のお知らせ */
  firstNotice: ChatEvent | null;
  /** 最初の自分の発言 */
  firstUser: ChatEvent | null;
  lastActivityAt: string | null;
  aiGeneration: number;
}

/** いまの動き: 作業中のとき、いちばん新しい作業の終わり・自分の発言より後ろの、最後のツールの呼び出し */
function activityOf(tail: readonly ChatEvent[]): CardActivity | null {
  for (let i = tail.length - 1; i >= 0; i--) {
    const e = tail[i];
    if (e.type === "tool_use") return { name: e.data.name, input: slimInput(e.data.input) };
    if (e.type === "result" || e.type === "user") return null;
  }
  return null;
}

/** いちばん新しい、返答のある最後まで終わった作業（止めた・失敗した作業の返答は、親へ渡せないので数えない） */
function replyOf(tail: readonly ChatEvent[]): ChildCard["reply"] {
  for (let i = tail.length - 1; i >= 0; i--) {
    const e = tail[i];
    if (e.type !== "result" || e.data.status !== "completed") continue;
    const text = lastReplyOfTurn(tail, e.id);
    if (text?.trim()) return { turn_event_id: e.id, excerpt: excerptOf(text) };
  }
  return null;
}

/** 失敗の理由: チャットの行の error、なければ終わりのほうの失敗の文（作業の終わり・エラーの記録） */
function failureOf(source: ChildCardSource): string | null {
  if (source.chat.status !== "failed") return null;
  if (source.chat.error?.trim()) return excerptOf(source.chat.error);
  for (let i = source.tail.length - 1; i >= 0; i--) {
    const e = source.tail[i];
    if (e.type === "error") return excerptOf(e.data.message);
    if (e.type === "result" && e.data.status === "failed" && e.data.text?.trim()) return excerptOf(e.data.text);
  }
  return null;
}

/** 引用の書き出しの長さの上限（カードの 1 行） */
const QUOTE_MAX = 120;

/** 発言の頭の引用（`> ` の行の続き）の書き出し。頭が引用でなければ null（子チャットで聞くとき、選んだ文は発言の頭に引用として入る） */
export function leadingQuote(text: string): string | null {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*>\s?(.*)$/.exec(line);
    if (!m) break;
    lines.push(m[1]);
  }
  const quote = excerptOf(lines.join(" "), QUOTE_MAX);
  return quote ? quote : null;
}

/** 子チャットのカード用の要約を作る（純粋。親のないチャットには作らない = 呼ぶ側で確かめる） */
export function childCardOf(source: ChildCardSource, parentChatId: number): ChildCard {
  const { handoff, firstNotice } = source;
  const turn = latestTurnRuntime(source.runtimeEvents, { actualEffort: providerCan(source.chat.provider, "actual_effort") });
  return {
    chat_id: source.chat.id,
    parent_chat_id: parentChatId,
    activity: source.chat.status === "running" ? activityOf(source.tail) : null,
    reply: replyOf(source.tail),
    handed: handoff?.type === "handoff" ? { turn_event_id: handoff.data.turn_event_id, via: handoff.data.via, at: handoff.created_at, parent_event_id: source.handedEventId } : null,
    failure: failureOf(source),
    last_activity_at: source.lastActivityAt,
    runtime: turn ? { model: turn.model, effort: turn.initEffort, permission_mode: turn.permissionMode } : null,
    effort: turn?.effort ?? null,
    origin_note: firstNotice?.type === "notice" ? firstNotice.data.message : null,
    quote: source.firstUser?.type === "user" ? leadingQuote(source.firstUser.data.text) : null,
    ai_generation: source.aiGeneration,
  };
}

/** 渡したあとに、まだ渡していない新しい答えがあるか（いちばん新しい返答が、最後に渡した作業より後ろ） */
export function hasFreshReply(card: Pick<ChildCard, "reply" | "handed">): boolean {
  return card.reply !== null && card.handed !== null && card.reply.turn_event_id > card.handed.turn_event_id;
}
