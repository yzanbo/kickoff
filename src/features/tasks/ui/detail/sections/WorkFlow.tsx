import type { SideCounts } from "@shared/tasks/findingHome";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { DesignSection } from "./DesignSection";
import { ReviewSection } from "./ReviewSection";
import { StepSection } from "./StepSection";
import { useWorkFlow } from "./useWorkFlow";

/** 作業の欄を作業の順に並べる（中身と見出しは workFlowModel.ts が一度に計算する） */
export function WorkFlow({ projectId, detail, counts }: { projectId: number; detail: TaskDetail; counts: Record<ReviewSide, SideCounts> }) {
  const flow = useWorkFlow(projectId, detail, counts);
  return (
    <>
      <ReviewSection projectId={projectId} detail={detail} side="spec" part={flow.review.spec} />
      <DesignSection projectId={projectId} task={detail.task} part={flow.design} />
      <StepSection projectId={projectId} detail={detail} kind="impl" part={flow.steps.impl} />
      <ReviewSection projectId={projectId} detail={detail} side="impl" part={flow.review.impl} />
      <StepSection projectId={projectId} detail={detail} kind="fix" part={flow.steps.fix} />
    </>
  );
}
