import { SPEC_DIR_LABEL } from "@shared/tasks/pathNames";
import type { TaskSummary } from "@shared/tasks/types";
import { FileRow } from "./FileRow";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import type { SpecFlowPart } from "./workFlowModel";

/** 「仕様」の欄（仕様書を開く行と、最後に変えた時刻。「ファイル」の欄にもそのまま並ぶ） */
export function SpecSection({ projectId, task, part }: { projectId: number; task: TaskSummary; part: SpecFlowPart }) {
  const { file } = part;
  const fold = useSectionFold(projectId, task, part.section, part.defaultOpen);
  return (
    <WorkSection section={part.section} head={part.head} fold={fold}>
      {file && <FileRow projectId={projectId} task={task} path={file.path} modifiedAt={file.modified_at} />}
      {file === null && <p className="task-detail-note muted small">仕様書は、タスクのフォルダの「{SPEC_DIR_LABEL}」の中に置きます。書くと、ここに出ます。</p>}
    </WorkSection>
  );
}
