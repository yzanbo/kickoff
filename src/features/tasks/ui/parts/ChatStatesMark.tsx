import "./ChatStatesMark.css";
import type { AgentState } from "@shared/chat/types";
import { StatusSlot, summaryState } from "@/features/chat/ui";
import { chatStatesTip } from "@/features/tasks/ui/chatDotModel";

/**
 * タスクの行の左端の、つながるチャットの状態の点（サイドバーのチャットの行と同じ StatusSlot。いちばん強い状態で、作業中でほかに未読があれば緑の点を重ねる）。
 * 乗せると状態ごとの数。乗せた文は StatusSlot の title（data-tip と重ねない）。チャットがなくても同じ幅を空ける
 */
export function ChatStatesMark({ states }: { states: readonly AgentState[] | undefined }) {
  return <span className="task-row-lead">{states?.length ? <StatusSlot {...summaryState(states)} label={chatStatesTip(states)} /> : null}</span>;
}
