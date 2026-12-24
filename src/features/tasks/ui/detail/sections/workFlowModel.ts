// 作業の欄の中身と見出しの計算。欄の印と、欄をまたぐ数を同じ値から出すため、部品ごとではなくここで一度に作る
import { baseName } from "@shared/foundation/path";
import type { NoteEntry } from "@shared/notes/types";
import type { SideCounts } from "@shared/tasks/findingHome";
import { DESIGN_FILE } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { StepListKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import { taskDesignEntries, taskReviewFiles } from "@/features/tasks/ui/fileTreeModel";
import { reviewSectionViewOf, type ReviewSectionView } from "./reviewSectionModel";
import { stepSectionViewOf, type StepSectionView } from "./stepSectionModel";
import { designNoteOf, sectionHeadOf, workSectionOpens, type SectionFacts, type SectionHead, type SectionNote, type WorkSection } from "./workSectionModel";

/** どの作業の欄にもあるもの（defaultOpen = その状態で初めに開くか） */
interface SectionPart {
  section: WorkSection;
  head: SectionHead;
  defaultOpen: boolean;
}

export interface ReviewPart extends SectionPart {
  view: ReviewSectionView;
  /** その側のレビューのファイル（まだ読めていなければ null） */
  files: string[] | null;
}

export interface DesignPart extends SectionPart {
  /** 「設計」フォルダのファイル（まだ読めていなければ null） */
  files: { path: string; modified_at: string }[] | null;
  /** 設計書があるか */
  written: boolean;
}

export interface StepPart extends SectionPart {
  view: StepSectionView;
}

export interface WorkFlowView {
  review: Record<ReviewSide, ReviewPart>;
  design: DesignPart;
  steps: Record<StepListKind, StepPart>;
}

/** 作業の欄の中身と見出し。entries = ノートの一覧（まだ読めていなければ null。フォルダが見つからないタスクは空） */
export function workFlowOf(detail: TaskDetail, counts: Record<ReviewSide, SideCounts>, entries: readonly NoteEntry[] | null): WorkFlowView {
  const { state, folder } = detail.task;
  const base = (section: WorkSection, facts: SectionFacts, note: SectionNote | null): SectionPart => ({
    section,
    head: sectionHeadOf(section, state, facts, note),
    defaultOpen: workSectionOpens(section, state, counts),
  });
  const reviewPart = (side: ReviewSide, section: WorkSection): ReviewPart => {
    const files = entries && taskReviewFiles(entries, folder, side);
    const view = reviewSectionViewOf(detail, side, counts[side], files && files.length > 0);
    return { ...base(section, view.facts, view.note), view, files };
  };
  const stepPart = (kind: StepListKind, section: WorkSection): StepPart => {
    const view = stepSectionViewOf(detail, kind);
    return { ...base(section, view.facts, view.note), view };
  };
  const designPart = (): DesignPart => {
    const files = entries && taskDesignEntries(entries, folder);
    const written = files?.some((f) => f.path === DESIGN_FILE) ?? false;
    const facts = { filled: state === "design_writing" || (files && files.length > 0), finished: written, left: 0 };
    return { ...base("design", facts, designNoteOf(state, written ? baseName(DESIGN_FILE) : null)), files, written };
  };
  return {
    review: { spec: reviewPart("spec", "spec_review"), impl: reviewPart("impl", "impl_review") },
    design: designPart(),
    steps: { impl: stepPart("impl", "impl"), fix: stepPart("fix", "review_fix") },
  };
}
