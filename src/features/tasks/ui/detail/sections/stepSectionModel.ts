// ステップの欄（実装・レビュー修正）の計算: その種類のリスト（作った順）と、見出しの進み。進みと済みは、その種類で最後に使ったリストだけで数える
// （やり直すと前のリストにチェックのない行が残るため）
import { countSteps, currentStepList, stepsOfList, type StepListKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import type { StepDraftTarget } from "@/features/tasks/ui/detail/addDrafts";
import { listViewOf, unlistedStepsView, type StepListView } from "@/features/tasks/ui/detail/taskStepsModel";
import type { SectionFacts, SectionNote } from "./workSectionModel";

export interface StepSectionView {
  lists: StepListView[];
  /** その種類で最後に使ったリスト（リストを作る前の書きかけの移し先。なければ null） */
  latest: Extract<StepDraftTarget, `list:${number}`> | null;
  facts: SectionFacts;
  /** 進み（やり直しで作ったリストがまだ空の間は、前のリストがあっても null） */
  note: SectionNote | null;
}

/** その種類の欄の中身。初めは、その種類で最後に使ったリストだけを開く。実装のリストがまだなければ、足すと「実装 1」ができる空のリストを出す */
export function stepSectionViewOf(detail: Pick<TaskDetail, "step_lists" | "steps">, kind: StepListKind): StepSectionView {
  const own = detail.step_lists.filter((l) => l.kind === kind);
  const current = currentStepList(detail.step_lists);
  const latest = currentStepList(own);
  const lists = own.map((l) => listViewOf(l, stepsOfList(detail.steps, l.id), { current: l.id === current?.id, defaultOpen: l.id === latest?.id }));
  if (kind === "impl" && latest === null) lists.push(unlistedStepsView({ current: current === null }));
  const { checked, total } = countSteps(latest === null ? [] : stepsOfList(detail.steps, latest.id));
  return {
    lists,
    latest: latest === null ? null : `list:${latest.id}`,
    facts: { filled: lists.some((l) => l.steps.length > 0), finished: total > 0, left: total - checked, fixing: false },
    note: total === 0 ? null : { text: `${checked}/${total}`, tone: "plain" },
  };
}
