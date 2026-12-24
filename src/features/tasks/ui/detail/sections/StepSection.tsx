import type { SideCounts } from "@shared/tasks/findingHome";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { StepListKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import { useMoveCurrentDraft } from "@/features/tasks/ui/detail/addDrafts";
import { StepList } from "@/features/tasks/ui/detail/TaskSteps";
import { unlistedStepsView } from "@/features/tasks/ui/detail/taskStepsModel";
import { stepSectionViewOf } from "./stepSectionModel";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import { sectionHeadOf, workSectionOpens, type WorkSection as WorkSectionId } from "./workSectionModel";

const SECTIONS: Record<StepListKind, WorkSectionId> = { impl: "impl", fix: "review_fix" };

/**
 * 「実装」と「レビュー修正」の欄（種類 kind のリストを作った順に並べ、見出しにその種類で最後に使ったリストの進みを出す）。
 * 実装は、リストができる前からステップを書いておける。修正のリストは指摘の修正を頼んだときにできるので、それまでは案内だけを出す
 */
export function StepSection({ projectId, detail, kind, counts }: { projectId: number; detail: TaskDetail; kind: StepListKind; counts: Record<ReviewSide, SideCounts> }) {
  const { task } = detail;
  const section = SECTIONS[kind];
  const view = stepSectionViewOf(detail, kind);
  const fold = useSectionFold(projectId, task, section, workSectionOpens(section, task.state, counts));
  const hasUnlistedDraft = useMoveCurrentDraft(projectId, task.number, kind === "impl" ? view.latest : null);
  const lists = hasUnlistedDraft ? [...view.lists, unlistedStepsView({ head: "リストを作る前の書きかけ" })] : view.lists;
  return (
    <WorkSection section={section} head={sectionHeadOf(section, task.state, view.facts, view.note)} fold={fold}>
      {/* 1 つ目は、リストができる前の空のリストと同じ部品のまま使う（作り直すと、初めのステップを足した欄からピントが外れるため） */}
      {lists.map((list, i) => (
        <StepList key={i === 0 ? "first" : list.key} projectId={projectId} detail={detail} view={list} />
      ))}
      {lists.length === 0 && <p className="task-detail-note muted small">指摘の修正を頼むと、AI がここにステップを書きます。</p>}
    </WorkSection>
  );
}
