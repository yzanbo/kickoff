// 入力欄の要約の決まり（純粋）。どこを要約するか・頼んだ文がいまどこにあるか・押せない理由・答えが届いた時にどうするか。
// パソコンの入力欄（composer/ui/summary）とスマホの入力欄（mobile/src/chat/summary）が同じ関数と文を使う
import { ASK_TEXT_MAX_CHARS } from "@shared/ai/contract";
import type { TextRange } from "./spliceText";

/** 要約する所（頼んだ時の範囲と、その文） */
export interface SummaryTarget extends TextRange {
  text: string;
}

/** 画面に出す文（パソコンとスマホで同じ文を出す） */
export const DRAFT_SUMMARY_TEXTS = {
  button: "要約",
  waiting: "要約しています…",
  pick: "AI を選んで要約",
  empty: "要約する文がありません",
  tooLong: (chars: number) =>
    `文が長すぎて要約できません（${chars.toLocaleString("ja-JP")} 字。${ASK_TEXT_MAX_CHARS.toLocaleString("ja-JP")} 字まで）。範囲を選べば、その分だけ要約できます`,
  notAskable: (providerLabel: string) => `${providerLabel} には要約を頼めません（▾ からほかの AI を選べます）`,
  changed: "要約に出した文が変わったので入れませんでした",
  regenerating: "作り直しています…",
  regenerateFailed: (message: string) => `作り直せませんでした（${message}）。前の案のままです`,
  failed: (message: string) => `要約できませんでした（${message}）`,
  replaced: "要約に置き換えました",
  undo: "元に戻す",
} as const;

/** 要約する所（選んでいて空白だけでなければその範囲、なければ全体。全体も空白だけなら null） */
export function summaryTarget(text: string, selection: TextRange): SummaryTarget | null {
  const start = Math.min(selection.start, selection.end);
  const end = Math.max(selection.start, selection.end);
  const picked = text.slice(start, end);
  if (picked.trim() !== "") return { start, end, text: picked };
  if (text.trim() === "") return null;
  return { start: 0, end: text.length, text };
}

/**
 * 頼んだ時の文がいまどこにあるか: ① 同じ位置に同じ文があればそこ、② なければ、いまの文にちょうど 1 回だけあればそこ、
 * ③ ほか（なくなった・2 回以上あってどれか決められない）は null（= 要約に出した文が変わった）
 */
export function locateSource(current: string, source: { start: number; text: string }): TextRange | null {
  if (source.text === "") return null;
  if (current.startsWith(source.text, source.start)) return { start: source.start, end: source.start + source.text.length };
  const first = current.indexOf(source.text);
  if (first < 0 || current.indexOf(source.text, first + 1) >= 0) return null;
  return { start: first, end: first + source.text.length };
}

/** 押せない理由（空・長すぎる（いまの字数を添える）・その AI に 1 回だけ聞けない。押せるなら null。字の数は text.length） */
export function summaryBlockReason(input: { target: SummaryTarget | null; askable: boolean; providerLabel: string }): string | null {
  if (!input.askable) return DRAFT_SUMMARY_TEXTS.notAskable(input.providerLabel);
  if (input.target === null) return DRAFT_SUMMARY_TEXTS.empty;
  if (input.target.text.length > ASK_TEXT_MAX_CHARS) return DRAFT_SUMMARY_TEXTS.tooLong(input.target.text.length);
  return null;
}

/** 答えが届いた時にどうするか（apply = すぐ入れる・wait = 変換が終わるのを待って決め直す・propose = 案で待つ・propose_changed = 変わったと添えて案で待つ） */
export type ArrivalAction = "apply" | "wait" | "propose" | "propose_changed";

/**
 * 答えが届いた時にどうするか（届いた時に 1 回だけ決める。戻ってきたときに決め直すと、勝手に置き換わるため）。
 * - located: 頼んだ文がいまもある（locateSource）。なければ変わったと添えて案で待つ
 * - autoReplace: 「確かめずに置き換える」。オフなら案で待つ
 * - looking: その入力欄を見ている（ほかの欄に書いている・ほかのチャットへ移ったなら、ピントを奪わないよう案で待つ）
 * - composing: 日本語入力の変換中（入れると変換が壊れるので、終わるのを待つ）
 * - holdIfTyped と typedSince: 頼んでから文が変わっていたら案で待つ（スマホ。TextInput は変換中かを知れず、差し替えると打っている途中の文字が乱れるため）
 */
export function arrivalAction(input: { located: boolean; autoReplace: boolean; looking: boolean; composing: boolean; holdIfTyped: boolean; typedSince: boolean }): ArrivalAction {
  if (!input.located) return "propose_changed";
  if (!input.autoReplace || !input.looking) return "propose";
  if (input.holdIfTyped && input.typedSince) return "propose";
  return input.composing ? "wait" : "apply";
}
