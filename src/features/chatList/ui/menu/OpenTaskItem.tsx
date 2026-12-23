import { ClipboardList } from "lucide-react";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { useOpen } from "@/foundation/ui/navigation/openScope";

/** 右クリックのメニューの「タスクを開く」（サイドバーのタスクの見出し・ボードのタスクのレーンの見出しで共通）。ツールパネルのタスクで、その 1 件を開く */
export function OpenTaskItem({ projectId, number }: { projectId: number; number: number }) {
  const open = useOpen();
  return (
    <MenuItem onSelect={() => open({ kind: "task", projectId, number })}>
      <ClipboardList size={14} /> タスクを開く
    </MenuItem>
  );
}
