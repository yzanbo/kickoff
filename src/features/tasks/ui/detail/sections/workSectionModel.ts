// 1 件の画面の作業の欄（仕様レビュー・設計・実装・実装後レビュー・レビュー修正）の決まり: 状態ごとに初めに開く欄・いまの作業の欄・もう過ぎた欄と、
// 見出しの印（済み・いまの作業）と中身がないときの文。状態を足したら、この表の書き忘れを型の検査が止める
import type { TaskState } from "@shared/chat/chatTask";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { SideCounts } from "@shared/tasks/findingHome";

/** 作業の欄（作業の順。並びと「過ぎた欄」はこの順で決まる） */
export const WORK_SECTIONS = ["spec_review", "design", "impl", "impl_review", "review_fix"] as const;
export type WorkSection = (typeof WORK_SECTIONS)[number];

export const WORK_SECTION_LABELS: Record<WorkSection, string> = {
  spec_review: "仕様レビュー",
  design: "設計",
  impl: "実装",
  impl_review: "実装後レビュー",
  review_fix: "レビュー修正",
};

/** 資料の欄と記録（作業の欄と違い、状態が変わっても開閉を変えない） */
export type RestSection = "files" | "refs" | "github" | "chats" | "history";

interface SectionPlan {
  /** いまの作業の欄（●。作業の欄の外で進む状態は null） */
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
const BEFORE: SectionPlan = { current: null, passed: 0, open: [], specLeft: null };
const AFTER: SectionPlan = { current: null, passed: WORK_SECTIONS.length, open: [], specLeft: null };
/** 実装後レビューの修正（直す指摘を見ながら、修正ステップを進める） */
const FIXING = at("review_fix", { open: ["impl_review", "review_fix"], specLeft: "fix" });

const PLANS: Record<TaskState, SectionPlan> = {
  spec_writing: BEFORE,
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
  done_checking: AFTER,
  done: AFTER,
  cancelled: AFTER,
};

/** その状態で、作業の欄を初めに開くか */
export function workSectionOpens(section: WorkSection, state: TaskState, counts: Record<ReviewSide, Pick<SideCounts, "open" | "fixTotal">>): boolean {
  const plan = PLANS[state];
  if (plan.open.includes(section)) return true;
  if (section !== "spec_review" || plan.specLeft === null) return false;
  return plan.specLeft === "open" ? counts.spec.open > 0 : counts.spec.fixTotal > 0;
}

/** 欄の中身の様子 */
export interface SectionFacts {
  /** 出すものが何かあるか（まだ読めていなければ null。「まだありません」を一瞬出さないため） */
  filled: boolean | null;
  /** 済みと言える中身があるか（レビューは 1 回以上終えた・実装と修正はステップがある・設計は設計書がある） */
  finished: boolean;
  /** 残り（未対応の指摘・済んでいないステップの数） */
  left: number;
}

/** 見出しの右の文（warn = 残りがあることを黄色で） */
export interface SectionNote {
  text: string;
  tone: "plain" | "warn";
}

export interface SectionHead {
  /** 印（done = 済み・current = いまの作業） */
  mark: "done" | "current" | null;
  note: SectionNote | null;
  /** 中身がないので薄く出す（いまの作業の欄は薄くしない） */
  faded: boolean;
}

/** 「設計」の見出しの右の文（作成中・確認待ち・済めば設計書の名前） */
export function designNoteOf(state: TaskState, fileName: string | null): SectionNote | null {
  if (state === "design_writing") return { text: "作成中", tone: "plain" };
  if (fileName === null) return null;
  return { text: state === "design_checking" ? "確認待ち" : fileName, tone: "plain" };
}

/**
 * 作業の欄の見出し。済みの印は、いまの作業より前にあり、終えた中身があって残りのない欄にだけ付ける（仕様へ戻ってやり直すと、後ろの欄の印は消えて数だけが残る）。
 * 中身がない欄は、もう過ぎていれば「なし」（飛ばした。これからやるように見えないように）、まだなら「まだありません」。note は中身があるときの文
 */
export function sectionHeadOf(section: WorkSection, state: TaskState, facts: SectionFacts, note: SectionNote | null): SectionHead {
  const plan = PLANS[state];
  const passed = WORK_SECTIONS.indexOf(section) < plan.passed;
  const current = plan.current === section;
  const mark = current ? "current" : passed && facts.finished && facts.left === 0 ? "done" : null;
  if (facts.filled === false) return { mark, note: { text: passed ? "なし" : "まだありません", tone: "plain" }, faded: !current };
  return { mark, note: facts.filled === null ? null : note, faded: false };
}
