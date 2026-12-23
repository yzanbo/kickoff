import { Files } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { TaskFileTree, useTaskFiles } from "@/features/tasks/ui/parts/TaskFileTree";
import { useSectionFold } from "./sections/useSectionFold";

/** 「ファイル」の欄（タスクのフォルダの中身。ファイルを押すとノートとして開く）。仕様作成のあいだだけ、初めから開く（作業の欄にまだ見るものがなく、仕様書を読み書きするため） */
export function TaskFiles({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const fold = useSectionFold(projectId, task, "files", task.state === "spec_writing");
  // 畳んでいても件数を見出しに出すので、いつも読む
  const { nodes, count } = useTaskFiles(projectId, task, true);
  const open = useOpen();
  return (
    <FoldSection look={FOLD_ROW} icon={Files} label="ファイル" count={count} open={fold.open} onToggle={fold.toggle}>
      <TaskFileTree task={task} nodes={nodes} onOpen={(path) => open({ kind: "note", projectId, path })} />
    </FoldSection>
  );
}
