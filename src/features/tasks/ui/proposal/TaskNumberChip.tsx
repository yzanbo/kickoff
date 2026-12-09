import { formatTaskNumber } from "@shared/chat/chatTask";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { open } from "@/foundation/ui/navigation/open";

/** タスクの番号のチップ（「0063」。押すとツールパネルのタスクでその 1 件を開く。確かめのカード・つないだ行） */
export function TaskNumberChip({ projectId, number }: { projectId: number; number: number }) {
  const label = formatTaskNumber(number);
  return (
    <TagButton className="task-number-chip" data-tip={`タスク ${label} を開く`} onClick={() => open({ kind: "task", projectId, number })}>
      {label}
    </TagButton>
  );
}
