import { DESIGN_DIR } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { FileRow } from "./FileRow";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import type { DesignFlowPart } from "./workFlowModel";

/** 「設計」の欄（「設計」フォルダのファイルを開く行と、最後に変えた時刻。「ファイル」の欄にもそのまま並ぶ） */
export function DesignSection({ projectId, task, part }: { projectId: number; task: TaskSummary; part: DesignFlowPart }) {
  const { files, written } = part;
  const writing = task.state === "design_writing";
  const fold = useSectionFold(projectId, task, part.section, part.defaultOpen);
  return (
    <WorkSection section={part.section} head={part.head} fold={fold}>
      {files?.map(({ path, modified_at }) => (
        <FileRow key={path} projectId={projectId} task={task} path={path} label={path.slice(DESIGN_DIR.length + 1)} modifiedAt={modified_at} />
      ))}
      {files !== null && !written && <p className="task-detail-note muted small">{writing ? "AI が設計書を書くと、ここに出ます。" : "設計を頼むと、設計書がここに出ます。"}</p>}
    </WorkSection>
  );
}
