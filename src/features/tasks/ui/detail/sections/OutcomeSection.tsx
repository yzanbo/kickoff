import "./OutcomeSection.css";
import type { TaskSummary } from "@shared/tasks/types";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import type { OutcomeFlowPart } from "./workFlowModel";

/** 「完了」と「取消」の欄（いまその状態なら日時を出し、片付けの記録があれば開いて見られる。見るだけで、状態は変えない） */
export function OutcomeSection({ projectId, task, part }: { projectId: number; task: TaskSummary; part: OutcomeFlowPart }) {
  const { section, head, outcome } = part;
  const fold = useSectionFold(projectId, task, section, false);
  const lines = outcome === null ? [] : [...outcome.done, ...outcome.left];
  return (
    <WorkSection
      section={section}
      head={head}
      fold={lines.length > 0 ? fold : null}
      actions={
        outcome && (
          <time className="task-section-note" dateTime={outcome.at} data-tip={formatFullDateTime(outcome.at)}>
            {formatDayTime(outcome.at)}
          </time>
        )
      }
    >
      <ul className="task-outcome">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </WorkSection>
  );
}
