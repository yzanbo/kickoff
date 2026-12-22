import { Files } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { TaskFileTree, useTaskFiles } from "@/features/tasks/ui/parts/TaskFileTree";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";

/** 「ファイル」の欄（タスクのフォルダの中身。ファイルを押すとノートとして開く） */
export function TaskFiles({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const fold = useFold("tasks", "detail:files");
  const { nodes, count } = useTaskFiles(nav.projectId, task, fold.open);
  return (
    <FoldSection look={FOLD_ROW} icon={Files} label="ファイル" count={count} open={fold.open} onToggle={fold.toggle}>
      <TaskFileTree task={task} nodes={nodes} onOpen={(path) => openNoteFrom(nav, path)} />
    </FoldSection>
  );
}
