// レビュー指摘の決まり（純粋な関数。コア・画面・AI の文で同じものを使う）: 側と直す範囲・修正の状態へ入るときの ☑・答えの見せ方・
// 「指摘なし」のバッジ・修正の記録の数え方
import { taskPhaseOf, type TaskPhase, type TaskState } from "@shared/chat/chatTask";
import { REVIEW_SIDE_LABELS, type FindingAnswer, type ReviewSide, type TaskReviewFinding } from "./reviews";

/** チップの名前（人が押して付け替えられるのでバッジではなくチップ） */
export const findingChipLabel = (needsHuman: boolean): string => (needsHuman ? "人の判断が要る" : "AI に任せてよい");

/** 大グループの側（仕様と、仕様書と設計書だけを書く設計のあいだは仕様側、ほかは実装側） */
const PHASE_SIDES: Record<TaskPhase, ReviewSide> = { spec: "spec", design: "spec", impl: "impl", review: "impl", done_checking: "impl", done: "impl", cancelled: "impl" };

/**
 * 大グループの側。どのレビューにも属さない指摘を足したときの側と、直す範囲を決める
 * （実装中に仕様の問題に気づいたら、仕様作成へ戻して仕様レビューから進めるのが素直なので、足すときに側を選ぶ切り替えは置かない）
 */
export const sideOfPhase = (phase: TaskPhase): ReviewSide => PHASE_SIDES[phase];

/** その側を直すときの範囲（仕様側は仕様側だけ: 仕様の段階ではコードを触らない。実装側は両方の側: 実装の段階では AI がコードも .md も直せる） */
const SCOPES: Record<ReviewSide, readonly ReviewSide[]> = { spec: ["spec"], impl: ["spec", "impl"] };

/** その側を直すときの範囲（修正の記録の対象を決める） */
export const scopeOfSide = (side: ReviewSide): readonly ReviewSide[] => SCOPES[side];

/** 状態の直す範囲（いまの大グループの直すボタンが直す側。［すべてチェック］・バッジ・自動の ☑・「この指摘だけ直して」で同じものを使う） */
export const fixScopeOf = (state: TaskState): readonly ReviewSide[] => SCOPES[sideOfPhase(taskPhaseOf(state))];

/** 指摘が範囲に入るか */
export const inFixScope = (scope: readonly ReviewSide[], f: Pick<TaskReviewFinding, "side">): boolean => scope.includes(f.side);

/** 修正の状態の側（仕様レビュー修正中 = 仕様側・実装後レビュー修正ステップ作成と修正中 = 実装側。ほかの状態は null） */
export function fixingSideOf(state: TaskState): ReviewSide | null {
  if (state === "spec_review_fixing") return "spec";
  return state === "impl_review_fix_step_writing" || state === "impl_review_fixing" ? "impl" : null;
}

/** まだ答えていない「人の判断が要る」指摘か（未対応のものだけ。直し終えたものには答えが要らない） */
export const isUnanswered = (f: Pick<TaskReviewFinding, "status" | "needs_human" | "answer">): boolean => f.status === "open" && f.needs_human && f.answer === null;

/** 見出しに出す「まだ答えていない 人の判断が要る N 件」（0 件なら null） */
export function unansweredLabelOf(findings: readonly Pick<TaskReviewFinding, "status" | "needs_human" | "answer">[]): string | null {
  const n = findings.filter(isUnanswered).length;
  return n > 0 ? `まだ答えていない 人の判断が要る ${n} 件` : null;
}

/** 「直さない」の選択肢の文（Kickoff がいつも選択肢の最後に出す。AI が理由を書いていなければ「直さない」だけ） */
export const skipOptionText = (reason: string | null): string => (reason === null ? "直さない" : `直さない: ${reason}`);

/** 修正の状態へ入るときの ☑（keep = 範囲に ☑ があるのでそのまま・check = 付ける・refuse = 入らずに断る） */
export type FixEntryCheck = { kind: "keep" } | { kind: "check"; ids: number[] } | { kind: "refuse"; reason: string };

export const NO_FINDINGS_TO_FIX = "直す指摘がありません（直す範囲に未対応の指摘がありません）";
export const ONLY_UNANSWERED_TO_FIX = "直す範囲の未対応は、まだ答えていない「人の判断が要る」指摘だけです。チャットで聞いて答えを書いてから直してください";

type CheckFacts = Pick<TaskReviewFinding, "id" | "side" | "status" | "selected_for_fix" | "needs_human" | "answer">;

/**
 * 修正の状態 to へ入るときの ☑。範囲は入る修正の状態の大グループで決める（頼まれたときの状態ではなく、これから直す範囲に合わせるため）。
 * 範囲の ☑ が 0 件なら範囲の未対応すべてに付ける（答えのない「人の判断が要る」指摘は除く。聞かずに直さないため）。
 * 付けるものがなければ断る（☑ が 0 件のまま修正に入らないため。答えのない指摘だけなら、先にチャットで聞いてもらう）
 */
export function fixEntryCheckOf(to: TaskState, findings: readonly CheckFacts[]): FixEntryCheck {
  const scope = fixScopeOf(to);
  const open = findings.filter((f) => f.status === "open" && inFixScope(scope, f));
  if (open.length === 0) return { kind: "refuse", reason: NO_FINDINGS_TO_FIX };
  if (open.some((f) => f.selected_for_fix)) return { kind: "keep" };
  const ids = open.filter((f) => !isUnanswered(f)).map((f) => f.id);
  return ids.length === 0 ? { kind: "refuse", reason: ONLY_UNANSWERED_TO_FIX } : { kind: "check", ids };
}

/** 直すボタンを押せない理由・ボタンで頼んだときに断る文（直す範囲の ☑ が 0 件） */
export const NO_FIX_CHECKS = "直す指摘に ☑ を付けてください";

/**
 * 直すボタンで直す指摘（直す範囲の、☑ の付いた未対応。☑ は未対応にしか付かないが、画面の古い中身でも数えないよう状態も見る）。
 * 0 件なら直すボタンは押せず、ボタンで頼んでもコアが断る（チャットで頼まれたときは、入るときの ☑ の決まりで付ける）
 */
export const checkedFixIdsOf = (state: TaskState, findings: readonly Pick<TaskReviewFinding, "id" | "side" | "status" | "selected_for_fix">[]): number[] => {
  const scope = fixScopeOf(state);
  return findings.flatMap((f) => (f.status === "open" && f.selected_for_fix && inFixScope(scope, f) ? [f.id] : []));
};

/** ［すべてチェック］のボタン（label = 名前・count = 範囲の未対応の数・allChecked = 全部に付いている（［チェックをすべて外す］に変わる）） */
export interface CheckAllView {
  label: string;
  count: number;
  allChecked: boolean;
}

/** 直す範囲の未対応をまとめて付け外しするボタン（範囲に未対応がなければ null で出さない。答えのない「人の判断が要る」指摘にも付ける） */
export function checkAllViewOf(state: TaskState, findings: readonly Pick<TaskReviewFinding, "side" | "status" | "selected_for_fix">[]): CheckAllView | null {
  const scope = fixScopeOf(state);
  const open = findings.filter((f) => f.status === "open" && inFixScope(scope, f));
  if (open.length === 0) return null;
  const allChecked = open.every((f) => f.selected_for_fix);
  const name = sideOfPhase(taskPhaseOf(state)) === "spec" ? "仕様レビューの未対応をすべてチェック" : "未対応をすべてチェック";
  return { label: allChecked ? "チェックをすべて外す" : `${name}（${open.length}）`, count: open.length, allChecked };
}

/** 確認の状態の側（確認でない状態は null） */
const CHECKING_SIDES: Record<TaskState, ReviewSide | null> = {
  spec_writing: null,
  spec_reviewing: null,
  spec_review_checking: "spec",
  spec_review_fixing: null,
  spec_review_fixed: null,
  design_writing: null,
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: null,
  implementing: null,
  impl_review_waiting: null,
  impl_reviewing: null,
  impl_review_checking: "impl",
  impl_review_fix_step_writing: null,
  impl_review_fixing: null,
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/**
 * 「仕様レビュー指摘なし」「実装後レビュー指摘なし」のバッジ（確認の状態で、直す範囲に未対応の指摘が 0 件のとき。ほかは null）。
 * 最新のレビューの件数ではなく直す範囲の未対応で数える（前のレビューで直さなかった指摘が残っていれば出さない。見送りは数えない）ので、
 * ☑ は未対応にしか付かないことと合わせて、バッジと押せる直すボタンが同時に出ない
 */
export function noFindingsLabelOf(state: TaskState, scopeOpenCount: number): string | null {
  const side = CHECKING_SIDES[state];
  return side === null || scopeOpenCount > 0 ? null : `${REVIEW_SIDE_LABELS[side]}指摘なし`;
}

/** 指摘の件数の要約（一覧の行・1 件の画面・AI の文で共通に使う） */
export interface FindingCounts {
  open: number;
  total: number;
  /** 直す範囲の未対応の数（「指摘なし」のバッジ） */
  scopeOpen: number;
  /** いまの修正の記録の対象の数（分母）と、そのうち直し終えた（修正済み・見送り）数（分子） */
  fixTotal: number;
  fixDone: number;
}

export const EMPTY_FINDING_COUNTS: FindingCounts = { open: 0, total: 0, scopeOpen: 0, fixTotal: 0, fixDone: 0 };

/**
 * 修正の進みに数える指摘か（targets = いまの修正の記録の対象の指摘の ID）。対象のうち ☑ が外れた未対応は数えない
 * （直し終える前に人や AI が ☑ を外したものは除く。直し終えたものは ☑ が自動で外れても数える。進みが止まったままにならないように）
 */
export const countsInFix = (f: Pick<TaskReviewFinding, "id" | "status" | "selected_for_fix">, targets: ReadonlySet<number> | null): boolean =>
  targets !== null && targets.has(f.id) && (f.status !== "open" || f.selected_for_fix);

/** 件数の要約（targets = いまの修正の記録の対象の指摘の ID。記録がなければ null）。欄ごとの数は findingHome.ts の sideCountsOf */
export function findingCountsOf(
  state: TaskState,
  findings: readonly Pick<TaskReviewFinding, "id" | "side" | "status" | "selected_for_fix">[],
  targets: ReadonlySet<number> | null,
): FindingCounts {
  const scope = fixScopeOf(state);
  const counts = { ...EMPTY_FINDING_COUNTS, total: findings.length };
  for (const f of findings) {
    const done = f.status !== "open";
    if (!done) counts.open++;
    if (!done && inFixScope(scope, f)) counts.scopeOpen++;
    if (countsInFix(f, targets)) {
      counts.fixTotal++;
      if (done) counts.fixDone++;
    }
  }
  return counts;
}

/** 修正の記録（作った側と時刻。対象の指摘は別に持つ） */
export interface FixRecordFacts {
  id: number;
  side: ReviewSide;
  created_at: string;
}

/**
 * いまの修正の記録: その側のいちばん新しい記録が、終えた同じ側のレビューのうちいちばん新しいもの（reviewCompletedAt）より後に作ったものなら、それ
 * （なければ undefined。記録は修正を始めるたびに作る: fixTargets の enterFixing）。前のレビューのための記録に新しい直しを混ぜない
 */
export function currentFixRecordOf<R extends FixRecordFacts>(records: readonly R[], side: ReviewSide, reviewCompletedAt: string | null): R | undefined {
  const latest = records.filter((r) => r.side === side).reduce<R | undefined>((a, r) => (a === undefined || r.id > a.id ? r : a), undefined);
  return latest !== undefined && (reviewCompletedAt === null || latest.created_at >= reviewCompletedAt) ? latest : undefined;
}

/** 答えの見出し（チャットで受けた答えは場所を添える。どこで答えても指摘の見え方を同じにし、あとで見返せるように） */
export const answerHeadOf = (answer: Pick<FindingAnswer, "via">): string => (answer.via === "chat" ? "答え（チャットで）" : "答え");

/** 答えの文（選んだ選択肢・「そのほか」の文・「直さない」の文。選択肢がもうなければ番号） */
export function answerTextOf(f: Pick<TaskReviewFinding, "options" | "skip_reason">, answer: Pick<FindingAnswer, "kind" | "option" | "text">): string {
  switch (answer.kind) {
    case "option":
      return f.options?.[answer.option ?? -1]?.text ?? `選択肢 ${(answer.option ?? 0) + 1}`;
    case "other":
      return `そのほか: ${answer.text ?? ""}`;
    case "skip":
      return skipOptionText(f.skip_reason);
  }
}

/**
 * 修正内容・見送り理由の見出し。見送りは、答えから来た理由なら場所を添える（「直さない」をチャットで答えた →「見送り理由（チャットで）」、
 * 「そのほか」の文で直す AI が見送った →「見送り理由（そのほかの答え）」）
 */
export function resolutionHeadOf(f: Pick<TaskReviewFinding, "status" | "resolution" | "answer">): string {
  if (f.status !== "wont_fix") return "修正内容";
  const a = f.answer;
  if (a?.kind === "skip" && a.via === "chat") return "見送り理由（チャットで）";
  if (a?.kind === "other" && a.text === f.resolution) return "見送り理由（そのほかの答え）";
  return "見送り理由";
}
