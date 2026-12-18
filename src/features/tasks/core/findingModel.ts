// レビュー指摘の決まりのうち、コアで当てるもの（純粋な関数）: AI が書くチップと問いの確かめ・未対応へ戻すときの ☑ と答えとチップ・
// 答えの読み替え。画面と AI の文でも使う決まり（直す範囲・答えの見せ方）は @shared/tasks/findings
import { answerTextOf } from "@shared/tasks/findings";
import type { FindingAnswer, FindingAnswerBody, FindingAnswerVia, FindingStatus, TaskReviewFinding } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { Invalid } from "@/foundation/core/errors";
import type { FindingChip } from "./db/findings";

/** AI が書くチップと問い（ツールの引数のまま。省いたチップは「AI に任せてよい」） */
export interface ChipInput {
  needs_human?: boolean;
  question?: string;
  options?: readonly { text: string; recommended?: boolean }[];
  skip_reason?: string;
}

/** 選択肢に「直さない」を書いたか（Kickoff がいつも最後に足すので、AI が書くと 2 つになる） */
const isSkipText = (text: string): boolean => text.startsWith("直さない");

/**
 * AI の入力からチップを作る（人の判断が要るなら問いと選択肢が要る・おすすめは 1 つまで・「直さない」は選択肢に入れず理由を skip_reason に書く）。
 * 合わなければ Invalid（AI に直して書き直してもらう）
 */
export function chipOfInput(input: ChipInput): FindingChip {
  const needsHuman = input.needs_human ?? false;
  const question = input.question?.trim() || null;
  const options = (input.options ?? []).map((o) => ({ text: o.text.trim(), recommended: o.recommended ?? false })).filter((o) => o.text !== "");
  if (options.some((o) => isSkipText(o.text))) throw new Invalid("「直さない」は Kickoff が選択肢の最後に出すので options に入れず、その理由だけを skip_reason に書いてください");
  if (options.filter((o) => o.recommended).length > 1) throw new Invalid("おすすめ（recommended）は選択肢の 1 つだけに付けてください");
  if (needsHuman && (question === null || options.length === 0)) throw new Invalid("「人の判断が要る」指摘には、問い（question）と選択肢（options）を書いてください");
  return { needsHuman, question, options: options.length > 0 ? options : null, skipReason: input.skip_reason?.trim() || null };
}

/** 未対応へ戻す道（user = 人の［未対応に戻す…］・from_wont_fix = AI が見送りから戻す・re_report = AI のレビュー中の再指摘・correction = AI の訂正） */
export type ReopenKind = "user" | "from_wont_fix" | "re_report" | "correction";

export const reopenKindOf = (actor: Actor, from: FindingStatus, inReview: boolean): ReopenKind =>
  actor === "user" ? "user" : from === "wont_fix" ? "from_wont_fix" : inReview ? "re_report" : "correction";

/** 未対応へ戻すときに変えるもの（selected = ☑（undefined はそのまま）・clearAnswer = 答えを消す・chip = 付け直すチップ（undefined はそのまま）） */
export interface ReopenEffect {
  selected: boolean | undefined;
  clearAnswer: boolean;
  chip: FindingChip | undefined;
}

export const FROM_WONT_FIX_NEEDS_QUESTION =
  "見送りの指摘を未対応に戻すときは「人の判断が要る」になるので、前に直さないと決めたことに触れた問い（question）と選択肢（options）を書いてください";

/**
 * 未対応へ戻すときの ☑・答え・チップ:
 * - 人の［未対応に戻す…］: ☑ を付けて答えを消す。チップはそのまま（直してほしくて戻すことが多いので、＋で足したときにそろえる）
 * - AI が見送りから戻す: いつも「人の判断が要る」で ☑ なし（人が直さないと決めたものを AI が勝手に直さない）。問いと選択肢が要る
 * - AI の再指摘: 新しく書いたのと同じ（チップを付け直し、AI に任せてよいなら ☑）。答えは消す（新しい問いに答えてもらうため）
 * - AI の訂正（修正済みにした指摘を、レビューの外で未対応へ直す）: ☑ を付け直し、答えは残す（人の答えは変わっていないので聞き直さない）
 */
export function reopenEffectOf(kind: ReopenKind, input: ChipInput): ReopenEffect {
  switch (kind) {
    case "user":
      return { selected: true, clearAnswer: true, chip: undefined };
    case "from_wont_fix":
      if (!input.question?.trim() || !input.options?.some((o) => o.text.trim())) throw new Invalid(FROM_WONT_FIX_NEEDS_QUESTION);
      return { selected: false, clearAnswer: true, chip: chipOfInput({ ...input, needs_human: true }) };
    case "re_report": {
      const chip = chipOfInput(input);
      return { selected: !chip.needsHuman, clearAnswer: true, chip };
    }
    case "correction":
      return { selected: true, clearAnswer: false, chip: undefined };
  }
}

/** 答えの本文を確かめて答えにする（選択肢の番号は選択肢の中だけ・「そのほか」は空でない文） */
export function answerOfBody(f: Pick<TaskReviewFinding, "options">, body: FindingAnswerBody, via: FindingAnswerVia, at: string): FindingAnswer {
  switch (body.kind) {
    case "option":
      if (!f.options || body.option < 0 || body.option >= f.options.length) throw new Invalid("選んだ選択肢がこの指摘にありません");
      return { kind: "option", option: body.option, text: null, via, answered_at: at };
    case "other": {
      const text = body.text.trim();
      if (!text) throw new Invalid("「そのほか」の答えを書いてください");
      return { kind: "other", option: null, text, via, answered_at: at };
    }
    case "skip":
      return { kind: "skip", option: null, text: null, via, answered_at: at };
  }
}

/**
 * AI のツールの答え（answer_option は 1 から数えた選択肢の番号で、選択肢の数 + 1 が「直さない」。answer_text は「そのほか」の文）を本文にする
 * （「直さない」は Kickoff が選択肢の最後に出すので、画面と同じ番号で選べるように）
 */
export function answerBodyOfTool(f: Pick<TaskReviewFinding, "options">, input: { answer_option?: number; answer_text?: string }): FindingAnswerBody {
  const count = f.options?.length ?? 0;
  if (input.answer_option !== undefined && input.answer_text !== undefined) throw new Invalid("answer_option と answer_text は、どちらか 1 つだけ書いてください");
  if (input.answer_option !== undefined) {
    if (input.answer_option === count + 1) return { kind: "skip" };
    if (input.answer_option < 1 || input.answer_option > count) throw new Invalid(`answer_option は 1〜${count + 1} で書いてください（${count + 1} は「直さない」）`);
    return { kind: "option", option: input.answer_option - 1 };
  }
  if (input.answer_text?.trim()) return { kind: "other", text: input.answer_text };
  throw new Invalid("答え（answer_option か answer_text）を書いてください");
}

/** 経緯に残す答えの文（チャットで受けた答えは場所を添える） */
export const answerNoteOf = (f: Pick<TaskReviewFinding, "options" | "skip_reason">, a: FindingAnswer): string =>
  `${answerTextOf(f, a)}${a.via === "chat" ? "（チャットで）" : ""}`;
