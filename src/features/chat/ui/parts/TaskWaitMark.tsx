import "./TaskWaitMark.css";
import { Hourglass } from "lucide-react";
import { openWaitsOf, waitsLabel, waitsTip, type ChatTaskWait } from "@shared/chat/chatWaits";
import type { TaskState } from "@shared/chat/chatTask";
import { cx } from "@/foundation/ui/lib/cx";

/** 印を出すタスク（一覧の行・チャットに添えるタスク・まとまりのタスクのどれでも。state の null は、まだ状態が分からないタスク = 出さない） */
interface WaitMarkTask {
  state: TaskState | null;
  waits?: readonly ChatTaskWait[];
}

/**
 * 完了待ちの印（見るだけ）。look は icon（砂時計だけ。文は読み上げと乗せた説明に）か text（砂時計と「0126・0143 の完了待ち」）。
 * 済んでいない相手がなければ何も描かないので、置く側は条件を持たない。title を空にするのは、外側の行の title が重ねて出ないようにするため
 */
export function TaskWaitMark({ task, look, className }: { task: WaitMarkTask | null | undefined; look: "icon" | "text"; className?: string }) {
  const waits = task?.state ? openWaitsOf({ state: task.state, waits: task.waits }) : [];
  if (waits.length === 0) return null;
  const label = waitsLabel(waits);
  return (
    <span className={cx("task-wait-mark", className)} data-look={look} title="" data-tip-title={label} data-tip={waitsTip(waits)}>
      <Hourglass size={12} {...(look === "icon" ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />
      {look === "text" && <span className="task-wait-mark-text">{label}</span>}
    </span>
  );
}
