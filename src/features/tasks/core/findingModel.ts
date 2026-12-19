// レビュー指摘の決まりのうち、コアで当てるもの（純粋な関数）: AI が書くチップと問いの確かめ・AI が変えられる状態の組・未対応へ戻すときの ☑ と
// 答えとチップ・答えの読み替え。画面と AI の文でも使う決まり（直す範囲・答えの見せ方）は @shared/tasks/findings
import { answerTextOf } from "@shared/tasks/findings";
import { FINDING_STATUS_LABELS, FINDING_STATUSES, type FindingAnswer, type FindingAnswerBody, type FindingAnswerVia, type FindingStatus, type TaskReviewFinding } from "@shared/tasks/reviews";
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

/**
 * AI が指摘の状態を変えられるか（もと → 先の全部の組。人はどれも変えられる）:
 * - ok = 変えられる（未対応へ戻すときの ☑・答え・チップは reopenEffectOf。見送りからは「人の判断が要る」になる）
 * - asked = 人に頼まれたときだけ（頼まれたかはコードで見分けられないので、ツールの説明と案内で守る）
 * - same = 同じ状態（状態は変えない。未対応だけは、レビュー中の再指摘として記録し直す）
 * - { human } = 人だけ（AI は断り、human の道を案内する）
 * 人が決めたこと（見送り）を AI が上書きする道を、ここ 1 か所で閉じる（守りを道ごとに書くと、道を足したときに守り忘れるため）
 */
export type AiFindingMove = "ok" | "asked" | "same" | { human: string };

export const AI_FINDING_MOVES: Record<FindingStatus, Record<FindingStatus, AiFindingMove>> = {
  open: { open: "same", fixed: "ok", wont_fix: "asked" },
  fixed: { open: "ok", fixed: "same", wont_fix: "asked" },
  // 見送りは人が直さないと決めたもの。AI が直すなら、未対応へ戻して人の答えを受けてから
  wont_fix: { open: "ok", fixed: { human: "直すなら、finding_status: open で「人の判断が要る」にして未対応に戻し、人の答えを受けてから直す" }, wont_fix: "same" },
};

/** AI がこの変え方をできるか確かめる（人だけの変え方なら、AI が代わりに取れる道を添えて Invalid） */
export function checkAiFindingMove(from: FindingStatus, to: FindingStatus): void {
  const move = AI_FINDING_MOVES[from][to];
  if (typeof move === "object") throw new Invalid(`「${FINDING_STATUS_LABELS[from]}」の指摘を「${FINDING_STATUS_LABELS[to]}」にできるのは人だけです（${move.human}）`);
}

/**
 * ツールの説明に添える、その状態へ AI が変えるときの限り（表から作る。頼まれたときだけのもとと、人だけのもと）。限りがなければ空
 */
export function aiFindingMoveNotes(to: FindingStatus): string[] {
  const froms = FINDING_STATUSES.filter((from) => AI_FINDING_MOVES[from][to] !== "same");
  const asked = froms.filter((from) => AI_FINDING_MOVES[from][to] === "asked");
  const labels = (list: readonly FindingStatus[]) => list.map((from) => FINDING_STATUS_LABELS[from]).join("・");
  const notes = asked.length === 0 ? [] : [asked.length === froms.length ? "人に頼まれたときだけ" : `${labels(asked)}からは人に頼まれたときだけ`];
  for (const from of froms) {
    const move = AI_FINDING_MOVES[from][to];
    if (typeof move === "object") notes.push(`${FINDING_STATUS_LABELS[from]}の指摘からは人だけ。${move.human}`);
  }
  return notes;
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
