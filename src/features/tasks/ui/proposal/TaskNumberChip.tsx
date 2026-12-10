import { taskNumberLabel } from "@shared/chat/chatTask";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { open } from "@/foundation/ui/navigation/open";

/**
 * タスクの番号のチップ（「0063」。押すとツールパネルのタスクでその 1 件を開く。確かめのカード・つないだ行）。
 * project: ほかのプロジェクトと区別が要る所（共通のチャットに出す、ほかのプロジェクトの確かめ）で前に付けるプロジェクトの名前（「kickoff 0063」）
 */
export function TaskNumberChip({ projectId, number, project = null }: { projectId: number; number: number; project?: string | null }) {
  const label = taskNumberLabel(number, project);
  return (
    <TagButton className="task-number-chip" data-tip={`タスク ${label} を開く`} onClick={() => open({ kind: "task", projectId, number })}>
      {label}
    </TagButton>
  );
}
