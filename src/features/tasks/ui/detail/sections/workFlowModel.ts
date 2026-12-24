// 「作業の流れ」の欄の中身と見出しの計算。欄の印と右上の数を同じ値から出すため、部品ごとではなくここで一度に作る
import { baseName } from "@shared/foundation/path";
import type { NoteEntry } from "@shared/notes/types";
import type { SideCounts } from "@shared/tasks/findingHome";
import { designFileOf, type TaskFileTime } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { StepListKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import { outcomeOf, type TaskOutcome } from "@/features/tasks/ui/closing/closingRecordModel";
import { taskDesignEntries, taskReviewFiles, taskSpecEntry } from "@/features/tasks/ui/fileTreeModel";
import { reviewSectionViewOf, type ReviewSectionView } from "./reviewSectionModel";
import { stepSectionViewOf, type StepSectionView } from "./stepSectionModel";
import {
  designNoteOf,
  flowProgressOf,
  outcomeHeadOf,
  sectionHeadOf,
  specNoteOf,
  workSectionOpens,
  type SectionFacts,
  type SectionHead,
  type SectionNote,
  type WorkSection,
} from "./workSectionModel";

/** 仕様〜レビュー修正のどの欄にもあるもの（defaultOpen = その状態で初めに開くか） */
interface FlowPart {
  section: WorkSection;
  head: SectionHead;
  defaultOpen: boolean;
}

export interface SpecFlowPart extends FlowPart {
  /** 仕様書（なければ null・まだ読めていなければ undefined） */
  file: TaskFileTime | null | undefined;
}

export interface ReviewFlowPart extends FlowPart {
  view: ReviewSectionView;
  /** その側のレビューのファイル（まだ読めていなければ null） */
  files: string[] | null;
}

export interface DesignFlowPart extends FlowPart {
  /** 設計のフォルダのファイル（まだ読めていなければ null） */
  files: TaskFileTime[] | null;
  /** 設計書があるか */
  written: boolean;
}

export interface StepFlowPart extends FlowPart {
  view: StepSectionView;
}

/** 「完了」と「取消」の欄（outcome = その状態になった日時と片付けの文。いまその状態でなければ null） */
export interface OutcomeFlowPart {
  section: "done" | "cancelled";
  head: SectionHead;
  outcome: TaskOutcome | null;
}

export interface WorkFlowView {
  /** 枠の右上の数（flowProgressOf） */
  progress: string | null;
  spec: SpecFlowPart;
  review: Record<ReviewSide, ReviewFlowPart>;
  design: DesignFlowPart;
  steps: Record<StepListKind, StepFlowPart>;
  done: OutcomeFlowPart;
  cancelled: OutcomeFlowPart;
}

/** 「作業の流れ」の中身。entries = ノートの一覧（まだ読めていなければ null。フォルダが見つからないタスクは空） */
export function workFlowOf(detail: TaskDetail, counts: Record<ReviewSide, SideCounts>, entries: readonly NoteEntry[] | null): WorkFlowView {
  const { state, folder, name, state_changed_at } = detail.task;
  const base = (section: WorkSection, facts: SectionFacts, note: SectionNote | null): FlowPart => ({
    section,
    head: sectionHeadOf(section, state, facts, note),
    defaultOpen: workSectionOpens(section, state, counts),
  });
  const specPart = (): SpecFlowPart => {
    const file = entries === null ? undefined : taskSpecEntry(entries, folder, name);
    const exists = file === undefined ? null : file !== null;
    return { ...base("spec", { filled: exists, finished: exists, left: 0, fixing: false }, specNoteOf(state, file ? baseName(file.path) : null)), file };
  };
  const reviewPart = (side: ReviewSide, section: WorkSection): ReviewFlowPart => {
    const files = entries && taskReviewFiles(entries, folder, side);
    const view = reviewSectionViewOf(detail, side, counts[side], files && files.length > 0);
    return { ...base(section, view.facts, view.note), view, files };
  };
  const designPart = (): DesignFlowPart => {
    const files = entries && taskDesignEntries(entries, folder);
    const design = files && designFileOf(files);
    const written = design !== null;
    const facts = { filled: state === "design_writing" || (files && files.length > 0), finished: files && written, left: 0, fixing: false };
    return { ...base("design", facts, designNoteOf(state, design && baseName(design.path))), files, written };
  };
  const stepPart = (kind: StepListKind, section: WorkSection): StepFlowPart => {
    const view = stepSectionViewOf(detail, kind);
    return { ...base(section, view.facts, view.note), view };
  };
  const outcomePart = (section: "done" | "cancelled"): OutcomeFlowPart => ({
    section,
    head: outcomeHeadOf(section, state),
    outcome: state === section ? outcomeOf(detail.events, section, state_changed_at) : null,
  });
  const parts = {
    spec: specPart(),
    review: { spec: reviewPart("spec", "spec_review"), impl: reviewPart("impl", "impl_review") },
    design: designPart(),
    steps: { impl: stepPart("impl", "impl"), fix: stepPart("fix", "review_fix") },
    done: outcomePart("done"),
    cancelled: outcomePart("cancelled"),
  };
  const ordered = [parts.spec, parts.review.spec, parts.design, parts.steps.impl, parts.review.impl, parts.steps.fix, parts.done];
  return { ...parts, progress: flowProgressOf(ordered.map((p) => p.head.mark), state) };
}
