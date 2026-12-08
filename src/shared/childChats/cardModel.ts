// 子チャットのカードの出し方の決まり（2 行目に出すもの・目立たせる操作・畳むか・並べる順）。パソコンの画面とスマホで同じ決まりを使う
import type { ApprovalKind } from "@shared/ai/approvals";
import { STATE_STRENGTH } from "@shared/chat/state";
import type { AgentState } from "@shared/chat/types";
import { excerptOf, hasFreshReply, type ChildCard } from "./cards";

/** 2 行目の種類（状態で替わる: 聞かれていること / いまの動き / 失敗の理由 / 結論の書き出し） */
export const CARD_LINE_KINDS = ["question", "approval", "activity", "failure", "reply"] as const;
export type CardLineKind = (typeof CARD_LINE_KINDS)[number];
/** 2 行目の頭のバッジの文 */
export const CARD_LINE_LABELS: Record<CardLineKind, string> = { question: "質問", approval: "承認", activity: "いま", failure: "理由", reply: "結論" };

export interface CardLine {
  kind: CardLineKind;
  text: string;
}

/** カードの 2 行目を決める材料（回答待ちの依頼は、そのチャットの最初の 1 つ） */
export interface CardLineInput {
  state: AgentState;
  approval: { kind: ApprovalKind; tool_name: string; input: Record<string, unknown>; title?: string } | null;
  card: Pick<ChildCard, "activity" | "reply" | "failure"> | null;
  /** チャットの行の失敗の文（要約がまだ届いていないときの理由） */
  error: string | null;
  /** ツールの呼び出しを 1 行の文にする（画面の toolText。パスの相対化も呼ぶ側） */
  describeTool: (name: string, input: Record<string, unknown>) => string;
}

/** 質問の依頼の、最初の質問の文（AskUserQuestion の入力。読めなければ null） */
function firstQuestion(input: Record<string, unknown>): string | null {
  const questions = input.questions;
  const first = Array.isArray(questions) ? (questions[0] as { question?: unknown } | undefined) : undefined;
  return typeof first?.question === "string" && first.question.trim() ? first.question : null;
}

/**
 * カードの 2 行目（1 行に切って出す）。回答待ち = 聞かれていること（質問の文・承認の見出しか呼び出し）/ 作業中 = いまの動き /
 * 失敗 = 理由 / 終わった = 結論の書き出し。出すものがなければ null（2 行目の高さは保ち、文だけ空ける）
 */
export function cardLineOf({ state, approval, card, error, describeTool }: CardLineInput): CardLine | null {
  if (state === "needs_input" && approval) {
    if (approval.kind === "question") return { kind: "question", text: excerptOf(firstQuestion(approval.input) ?? approval.title ?? "質問があります") };
    return { kind: "approval", text: excerptOf(approval.title?.trim() || describeTool(approval.tool_name, approval.input)) };
  }
  if (state === "running") return { kind: "activity", text: card?.activity ? excerptOf(describeTool(card.activity.name, card.activity.input)) : "考えています" };
  if (state === "failed") {
    const reason = card?.failure ?? (error?.trim() ? excerptOf(error) : null);
    return reason ? { kind: "failure", text: reason } : null;
  }
  return card?.reply ? { kind: "reply", text: card.reply.excerpt } : null;
}

/** カードで目立たせる操作（状態ごとに「いまやること」を 1 つ。なければ null） */
export const CARD_ACTIONS = ["answer", "resume", "hand"] as const;
export type CardAction = (typeof CARD_ACTIONS)[number];

/**
 * 目立たせる操作: 回答待ち = 答える / 失敗 = 再開 / 終わって、まだ親へ渡していない答えがある = 親チャットに渡す / 作業中・渡し終えた = なし。
 * 親へ渡せるのは、アーカイブしていない子チャットの、最後まで終わった作業の返答だけ
 */
export function cardActionOf(state: AgentState, card: Pick<ChildCard, "reply" | "handed"> | null, archived: boolean): CardAction | null {
  if (state === "needs_input") return "answer";
  if (archived) return null;
  if (state === "failed") return "resume";
  if (state === "running" || !card?.reply) return null;
  return card.handed === null || hasFreshReply(card) ? "hand" : null;
}

/**
 * 1 行に畳むか: アーカイブした・親へ渡し終えた（渡したあとの新しい答えがない）子チャット。読んだだけでは畳まない。
 * 回答待ち・作業中・失敗は、渡し終えていても畳まない（呼ばれていること・動いていることを隠さない）
 */
export function isFoldedCard(state: AgentState, card: Pick<ChildCard, "reply" | "handed"> | null, archived: boolean): boolean {
  if (state === "needs_input" || state === "running") return false;
  if (archived) return true;
  if (state === "failed") return false;
  return card !== null && card.handed !== null && !hasFreshReply(card);
}

/** 同じ記録の下に出す子チャットの数の上限（超えた分は「ほか n 件」に畳む） */
export const CARDS_PER_HOST = 3;

/** 見てほしい順（印をまとめる強さ STATE_STRENGTH と同じ: 回答待ち → 作業中 → 失敗 → 未読 → 既読。出す分を選ぶ順で、並びではない）。同じ様子なら作った順 */
const pickRank = (state: AgentState): number => STATE_STRENGTH.indexOf(state);

/**
 * 同じ記録の下の子チャットを、出す分（CARDS_PER_HOST まで。見てほしい順に選び、並びは作った順のまま）と「ほか n 件」に分ける。
 * 数が上限以下なら、すべて出す
 */
export function splitCards<T extends { id: number }>(chats: readonly T[], stateOf: (chat: T) => AgentState, limit = CARDS_PER_HOST): { shown: T[]; more: T[] } {
  if (chats.length <= limit) return { shown: [...chats], more: [] };
  const picked = new Set([...chats].sort((a, b) => pickRank(stateOf(a)) - pickRank(stateOf(b)) || a.id - b.id).slice(0, limit));
  return { shown: chats.filter((c) => picked.has(c)), more: chats.filter((c) => !picked.has(c)) };
}
