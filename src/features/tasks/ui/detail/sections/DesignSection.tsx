import { FileText } from "lucide-react";
import type { SideCounts } from "@shared/tasks/findingHome";
import { taskFolderPath } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { taskDesignEntry } from "@/features/tasks/ui/fileTreeModel";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import { designNoteOf, sectionHeadOf, workSectionOpens } from "./workSectionModel";

/** 「設計」の欄（設計書を開く行と、最後に変えた時刻。設計書は「ファイル」の欄にもそのまま並ぶ） */
export function DesignSection({ projectId, task, counts }: { projectId: number; task: TaskSummary; counts: Record<ReviewSide, SideCounts> }) {
  const list = useNoteList(projectId, !task.folder_missing);
  const open = useOpen();
  const file = task.folder_missing ? null : list.data ? taskDesignEntry(list.data.entries, task.folder) : undefined;
  const writing = task.state === "design_writing";
  const fold = useSectionFold(projectId, task, "design", workSectionOpens("design", task.state, counts));
  const head = sectionHeadOf(
    "design",
    task.state,
    { filled: writing || file ? true : file === undefined ? null : false, finished: file != null, left: 0 },
    designNoteOf(task.state, file?.name ?? null),
  );
  return (
    <WorkSection section="design" head={head} fold={fold}>
      {file && (
        <button type="button" className="list-item task-review-file-link" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, file.name) })}>
          <FileText size={13} className="muted" aria-hidden />
          <span className="task-section-file">{file.name}</span>
          <span className="muted small" data-tip={formatFullDateTime(file.modified_at)}>
            {formatDayTime(file.modified_at)}
          </span>
        </button>
      )}
      {file === null && <p className="task-detail-note muted small">{writing ? "AI が設計書を書くと、ここに出ます。" : "設計を頼むと、設計書がここに出ます。"}</p>}
    </WorkSection>
  );
}
