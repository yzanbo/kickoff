import "./TaskHistory.css";
import { History } from "lucide-react";
import { ACTOR_LABELS, type TaskDetail } from "@shared/tasks/types";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { eventText } from "@/features/tasks/ui/taskEventModel";
import { useSectionFold } from "./sections/useSectionFold";

/** 「記録」の欄（はじめ畳む。古い順に、誰が・いつ・何が変わったか） */
export function TaskHistory({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const { events } = detail;
  const fold = useSectionFold(projectId, detail.task, "history", false);
  return (
    <FoldSection look={FOLD_ROW} icon={History} label="記録" count={events.length} open={fold.open} onToggle={fold.toggle}>
      {events.length === 0 ? (
        <p className="task-detail-note muted small">まだ何も変わっていません。</p>
      ) : (
        <ol className="task-events">
          {events.map((event) => (
            <li key={event.id} className="task-event">
              <span className="task-event-who muted small">{ACTOR_LABELS[event.actor]}</span>
              <time className="task-event-when muted small" dateTime={event.created_at} data-tip={formatFullDateTime(event.created_at)}>
                {formatDayTime(event.created_at)}
              </time>
              <span className="task-event-text">{eventText(event.detail)}</span>
            </li>
          ))}
        </ol>
      )}
    </FoldSection>
  );
}
