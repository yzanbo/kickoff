import { baseName } from "@shared/foundation/path";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { useOpen } from "@/foundation/ui/navigation/openScope";

interface FileRowProps {
  projectId: number;
  task: TaskSummary;
  /** タスクのフォルダからの相対 */
  path: string;
  label?: string;
  /** 最後に変えた時刻（省けば出さない） */
  modifiedAt?: string;
}

/** 作業の欄の、タスクのフォルダのファイルを開く行 */
export function FileRow({ projectId, task, path, label = baseName(path), modifiedAt }: FileRowProps) {
  const open = useOpen();
  return (
    <button type="button" className="list-item task-review-file-link" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, path) })}>
      <FileIcon name={baseName(path)} />
      <span className="task-section-file">{label}</span>
      {modifiedAt !== undefined && (
        <span className="muted small" data-tip={formatFullDateTime(modifiedAt)}>
          {formatDayTime(modifiedAt)}
        </span>
      )}
    </button>
  );
}
