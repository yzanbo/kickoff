// 1 件の画面の「作業の流れ」の決まり: 状態ごとに初めに開く欄・いまの作業の欄・もう過ぎた欄と、左の線の上の印・右上の数・中身がないときの文。
// 状態を足したら、この表の書き忘れを型の検査が止める
import type { TaskState } from "@shared/chat/chatTask";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { SideCounts } from "@shared/tasks/findingHome";

/** 作業の欄（作業の順。並び・「過ぎた欄」・右上の数は、この順で決まる） */
export const WORK_SECTIONS = ["spec", "spec_review", "design", "impl", "impl_review", "review_fix", "done"] as const;
export type WorkSection = (typeof WORK_SECTIONS)[number];

/** 「作業の流れ」に並ぶ欄（「取消」は流れの先ではないので、作業の順には入れない） */
export type FlowSection = WorkSection | "cancelled";

export const WORK_SECTION_LABELS: Record<FlowSection, string> = {
  spec: "仕様",
  spec_review: "仕様レビュー",
  design: "設計",
  impl: "実装",
  impl_review: "実装後レビュー",
  review_fix: "レビュー修正",
  done: "完了",
  cancelled: "取消",
};

/** 資料の欄と記録（作業の欄と違い、状態が変わっても開閉を変えない） */
export type RestSection = "files" | "refs" | "github" | "chats" | "history";

interface SectionPlan {
  /** いまの作業の欄（●。もう終わった状態は null） */
  current: WorkSection | null;
  /** もう過ぎた欄の数（WORK_SECTIONS の先頭から） */
  passed: number;
  /** 初めに開く欄 */
  open: readonly WorkSection[];
  /** 仕様レビューの残りがあれば「仕様レビュー」も開く（open = 未対応が残っている・fix = いま直す指摘に入っている） */
  specLeft: "open" | "fix" | null;
}

/** その欄で作業している状態（前の欄は過ぎている） */
const at = (section: WorkSection, plan: Partial<SectionPlan> = {}): SectionPlan => ({
  current: section,
  passed: WORK_SECTIONS.indexOf(section),
  open: [section],
  specLeft: null,
  ...plan,
});
/** 実装後レビューの修正（直す指摘を見ながら、修正ステップを進める） */
const FIXING = at("review_fix", { open: ["impl_review", "review_fix"], specLeft: "fix" });

const PLANS: Record<TaskState, SectionPlan> = {
  spec_writing: at("spec"),
  spec_reviewing: at("spec_review"),
  spec_review_checking: at("spec_review"),
  spec_review_fixing: at("spec_review"),
  spec_review_fixed: at("spec_review"),
  design_writing: at("design"),
  design_checking: at("design"),
  impl_waiting: at("impl"),
  impl_step_writing: at("impl"),
  implementing: at("impl"),
  impl_review_waiting: at("impl_review"),
  impl_reviewing: at("impl_review"),
  impl_review_checking: at("impl_review", { specLeft: "open" }),
  impl_review_fix_step_writing: FIXING,
  impl_review_fixing: FIXING,
  impl_review_fixed: FIXING,
  // 片付けの選びと［完了にする］は「次にやること」の枠にあるので、開くものがない
  done_checking: at("done", { open: [] }),
  done: { current: null, passed: WORK_SECTIONS.length, open: [], specLeft: null },
  cancelled: { current: null, passed: WORK_SECTIONS.indexOf("done"), open: [], specLeft: null },
};

/** その状態で、作業の欄を初めに開くか */
export function workSectionOpens(section: WorkSection, state: TaskState, counts: Record<ReviewSide, Pick<SideCounts, "open" | "fixTotal">>): boolean {
  const plan = PLANS[state];
  if (plan.open.includes(section)) return true;
  if (section !== "spec_review" || plan.specLeft === null) return false;
  return plan.specLeft === "open" ? counts.spec.open > 0 : counts.spec.fixTotal > 0;
}

/** 指摘を直している状態か（実装側は、修正ステップの作成から修正済みまで） */
export const isFixingFindings = (state: TaskState): boolean => state === "spec_review_fixing" || PLANS[state].current === "review_fix";

/** 欄の中身の様子 */
export interface SectionFacts {
  /** 出すものが何かあるか（まだ読めていなければ null。「まだありません」を一瞬出さないため） */
  filled: boolean | null;
  /** 終えたと言える中身があるか（仕様は仕様書・設計は設計書・レビューは 1 回以上終えたかファイルだけがある・実装と修正はステップ。まだ読めていなければ null） */
  finished: boolean | null;
  /** 残り（未対応の指摘・済んでいないステップの数） */
  left: number;
  /** いま直す指摘が残っているか（レビューの欄だけ） */
  fixing: boolean;
}

/** 左の線の上の印（unfinished = 終えないまま取消にした・off = 取消ではない） */
export type FlowMark = "current" | "todo" | "left" | "unfinished" | "done" | "skipped" | "cancelled" | "off";

/** 印の読み上げ */
export const FLOW_MARK_LABELS: Record<FlowMark, string> = {
  current: "いまの作業",
  todo: "まだ",
  left: "やり残しあり",
  unfinished: "終えていない",
  done: "済み",
  skipped: "飛ばした",
  cancelled: "取消",
  off: "取消ではない",
};

/** 見出しの右の文（warn = 残りがあることを黄色で） */
export interface SectionNote {
  text: string;
  tone: "plain" | "warn";
}

export interface SectionHead {
  /** null = 過ぎた欄だが、まだ読めていない（読めたあとに変わる印を出さない） */
  mark: FlowMark | null;
  note: SectionNote | null;
  /** 中身がないので薄く出す（いまの作業の欄は薄くしない） */
  faded: boolean;
}

const plain = (text: string): SectionNote => ({ text, tone: "plain" });

/** 「仕様」の見出しの右の文（作成中・先へ進んだら仕様書の名前） */
export const specNoteOf = (state: TaskState, fileName: string | null): SectionNote | null => (fileName === null ? null : plain(state === "spec_writing" ? "作成中" : fileName));

/** 「設計」の見出しの右の文（作成中・確認待ち・済めば設計書の名前） */
export function designNoteOf(state: TaskState, fileName: string | null): SectionNote | null {
  if (state === "design_writing") return plain("作成中");
  if (fileName === null) return null;
  return plain(state === "design_checking" ? "確認待ち" : fileName);
}

/** 仕様〜レビュー修正の印（上から順に見て、先に当てはまるもの。「完了」「取消」は outcomeHeadOf） */
function markOf(section: WorkSection, state: TaskState, facts: SectionFacts): FlowMark | null {
  const plan = PLANS[state];
  if (plan.current === section) return "current";
  if (plan.current === "review_fix" && facts.fixing) return "current";
  if (WORK_SECTIONS.indexOf(section) >= plan.passed) return "todo";
  if (facts.finished === null) return null;
  if (facts.left > 0) return state === "cancelled" ? "unfinished" : "left";
  return facts.finished ? "done" : "skipped";
}

/**
 * 仕様〜レビュー修正の見出し。中身がない欄は、もう過ぎていれば「なし」（これからやるように見えないように）、まだなら「まだありません」。
 * note は中身があるときの文
 */
export function sectionHeadOf(section: WorkSection, state: TaskState, facts: SectionFacts, note: SectionNote | null): SectionHead {
  const plan = PLANS[state];
  const mark = markOf(section, state, facts);
  if (facts.filled === false) return { mark, note: plain(WORK_SECTIONS.indexOf(section) < plan.passed ? "なし" : "まだありません"), faded: plan.current !== section };
  return { mark, note: facts.filled === null ? null : note, faded: false };
}

/** 「完了」と「取消」の見出し（中身によらず、状態だけで決まる。note が null なら、部品がその状態になった日時を出す） */
export function outcomeHeadOf(section: "done" | "cancelled", state: TaskState): SectionHead {
  if (section === "cancelled") return state === "cancelled" ? { mark: "cancelled", note: null, faded: false } : { mark: "off", note: plain("–"), faded: true };
  if (state === "done") return { mark: "done", note: null, faded: false };
  if (state === "done_checking") return { mark: "current", note: plain("確認待ち"), faded: false };
  return state === "cancelled" ? { mark: "unfinished", note: plain("なし"), faded: true } : { mark: "todo", note: plain("まだです"), faded: true };
}

/**
 * 枠の右上の数（済んだ欄 / 飛ばした欄を引いた全体。引かないと、全部終わっても足りないように見える）。marks は作業の順の 7 つの印。
 * 取消のタスクは数の代わりに「取消」。まだ読めていない欄があれば null（読めたあとに全体の数が変わって見えるため）
 */
export function flowProgressOf(marks: readonly (FlowMark | null)[], state: TaskState): string | null {
  if (state === "cancelled") return WORK_SECTION_LABELS.cancelled;
  if (marks.includes(null)) return null;
  return `${marks.filter((m) => m === "done").length} / ${marks.filter((m) => m !== "skipped").length}`;
}
