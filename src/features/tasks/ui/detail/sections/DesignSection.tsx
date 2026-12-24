import { baseName } from "@shared/foundation/path";
import type { SideCounts } from "@shared/tasks/findingHome";
import { DESIGN_DIR, DESIGN_FILE } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import { useNoteList } from "@/features/notes/ui";
import { taskDesignEntries } from "@/features/tasks/ui/fileTreeModel";
import { FileRow } from "./FileRow";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import { designNoteOf, sectionHeadOf, workSectionOpens } from "./workSectionModel";

/** 「設計」の欄（「設計」フォルダのファイルを開く行と、最後に変えた時刻。「ファイル」の欄にもそのまま並ぶ） */
export function DesignSection({ projectId, task, counts }: { projectId: number; task: TaskSummary; counts: Record<ReviewSide, SideCounts> }) {
  const list = useNoteList(projectId, !task.folder_missing);
  const files = task.folder_missing ? [] : list.data ? taskDesignEntries(list.data.entries, task.folder) : null;
  const written = files?.some((f) => f.path === DESIGN_FILE) ?? false;
  const writing = task.state === "design_writing";
  const fold = useSectionFold(projectId, task, "design", workSectionOpens("design", task.state, counts));
  const head = sectionHeadOf(
    "design",
    task.state,
    { filled: writing || (files === null ? null : files.length > 0), finished: written, left: 0 },
    designNoteOf(task.state, written ? baseName(DESIGN_FILE) : null),
  );
  return (
    <WorkSection section="design" head={head} fold={fold}>
      {files?.map(({ path, modified_at }) => (
        <FileRow key={path} projectId={projectId} task={task} path={path} label={path.slice(DESIGN_DIR.length + 1)} modifiedAt={modified_at} />
      ))}
      {files !== null && !written && <p className="task-detail-note muted small">{writing ? "AI が設計書を書くと、ここに出ます。" : "設計を頼むと、設計書がここに出ます。"}</p>}
    </WorkSection>
  );
}
