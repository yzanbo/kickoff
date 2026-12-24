import "./TaskWaitChip.css";
import { Hourglass } from "lucide-react";
import type { ChatTask } from "@shared/chat/chatTask";
import { openWaitsOf, waitsLabel, waitsTip } from "@shared/chat/chatWaits";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { open } from "@/foundation/ui/navigation/open";

/**
 * 見出しに置く完了待ちのチップ（「0126・0143 の完了待ち」。押すとツールパネルのタスクで、待つ側のタスクを開く）。済んでいない相手がなければ何も描かない。
 * 狭い行（.waits-short。useWaitsShort が付ける）では砂時計だけになるので、文は読み上げと乗せた説明の見出しにも入れる
 */
export function TaskWaitChip({ projectId, task }: { projectId: number; task: Pick<ChatTask, "number" | "state" | "waits"> }) {
  const waits = openWaitsOf(task);
  if (waits.length === 0) return null;
  const label = waitsLabel(waits);
  return (
    <TagButton
      className="task-wait-chip"
      aria-label={label}
      data-tip-title={label}
      data-tip={waitsTip(waits)}
      onClick={() => open({ kind: "task", projectId, number: task.number })}
    >
      <Hourglass size={12} aria-hidden />
      <span className="task-wait-chip-text">{label}</span>
    </TagButton>
  );
}
