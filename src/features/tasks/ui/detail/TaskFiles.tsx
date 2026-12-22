import { Files } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { TaskFileTree, useTaskFiles } from "@/features/tasks/ui/parts/TaskFileTree";

/** 「ファイル」の欄（タスクのフォルダの中身。ファイルを押すとノートとして開く） */
export function TaskFiles({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const fold = useFold("tasks", "detail:files");
  const { nodes, count } = useTaskFiles(projectId, task, fold.open);
  const open = useOpen();
  return (
    <FoldSection look={FOLD_ROW} icon={Files} label="ファイル" count={count} open={fold.open} onToggle={fold.toggle}>
      <TaskFileTree task={task} nodes={nodes} onOpen={(path) => open({ kind: "note", projectId, path })} />
    </FoldSection>
  );
}
