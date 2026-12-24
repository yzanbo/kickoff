import type { SideCounts } from "@shared/tasks/findingHome";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { DesignSection } from "./DesignSection";
import { OutcomeSection } from "./OutcomeSection";
import { ReviewSection } from "./ReviewSection";
import { SectionFrame } from "./SectionFrame";
import { SpecSection } from "./SpecSection";
import { StepSection } from "./StepSection";
import { useWorkFlow } from "./useWorkFlow";

/** 「作業の流れ」の枠（仕様〜完了の 7 つを作業の順に縦の線でつなぎ、その下に「取消」。中身と見出しは workFlowModel.ts が一度に計算する） */
export function WorkFlow({ projectId, detail, counts }: { projectId: number; detail: TaskDetail; counts: Record<ReviewSide, SideCounts> }) {
  const flow = useWorkFlow(projectId, detail, counts);
  const { task } = detail;
  return (
    <SectionFrame title="作業の流れ" note={flow.progress}>
      <div className="task-flow">
        <SpecSection projectId={projectId} task={task} part={flow.spec} />
        <ReviewSection projectId={projectId} detail={detail} side="spec" part={flow.review.spec} />
        <DesignSection projectId={projectId} task={task} part={flow.design} />
        <StepSection projectId={projectId} detail={detail} kind="impl" part={flow.steps.impl} />
        <ReviewSection projectId={projectId} detail={detail} side="impl" part={flow.review.impl} />
        <StepSection projectId={projectId} detail={detail} kind="fix" part={flow.steps.fix} />
        <OutcomeSection projectId={projectId} task={task} part={flow.done} />
        <OutcomeSection projectId={projectId} task={task} part={flow.cancelled} />
      </div>
    </SectionFrame>
  );
}
