import type { StepListKind } from "@shared/tasks/steps";
import type { TaskDetail } from "@shared/tasks/types";
import { useMoveCurrentDraft } from "@/features/tasks/ui/detail/addDrafts";
import { StepList } from "@/features/tasks/ui/detail/TaskSteps";
import { unlistedStepsView } from "@/features/tasks/ui/detail/taskStepsModel";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import type { StepFlowPart } from "./workFlowModel";

/**
 * 「実装」と「レビュー修正」の欄（種類 kind のリストを作った順に並べ、見出しにその種類で最後に使ったリストの進みを出す）。
 * 実装は、リストができる前からステップを書いておける。修正のリストは指摘の修正を頼んだときにできるので、それまでは案内だけを出す
 */
export function StepSection({ projectId, detail, kind, part }: { projectId: number; detail: TaskDetail; kind: StepListKind; part: StepFlowPart }) {
  const { task } = detail;
  const { view } = part;
  const fold = useSectionFold(projectId, task, part.section, part.defaultOpen);
  const hasUnlistedDraft = useMoveCurrentDraft(projectId, task.number, kind === "impl" ? view.latest : null);
  const lists = hasUnlistedDraft ? [...view.lists, unlistedStepsView({ head: "リストを作る前の書きかけ" })] : view.lists;
  return (
    <WorkSection section={part.section} head={part.head} fold={fold}>
      {/* 1 つ目は、リストができる前の空のリストと同じ部品のまま使う（作り直すと、初めのステップを足した欄からピントが外れるため） */}
      {lists.map((list, i) => (
        <StepList key={i === 0 ? "first" : list.key} projectId={projectId} detail={detail} view={list} />
      ))}
      {lists.length === 0 && <p className="task-detail-note muted small">指摘の修正を頼むと、AI がここにステップを書きます。</p>}
    </WorkSection>
  );
}
