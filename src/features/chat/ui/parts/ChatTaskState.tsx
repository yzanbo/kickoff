import "./ChatTaskState.css";
import type { ButtonHTMLAttributes } from "react";
import { ClipboardList } from "lucide-react";
import { NO_TASK_LABEL, TASK_STATE_LABELS, taskTurnOf, type TaskState } from "@shared/chat/chatTask";
import { Tag, TagButton } from "@/foundation/ui/kit/Tag";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { cx } from "@/foundation/ui/lib/cx";

/** タスクの状態のバッジ（見るだけ。色は誰の番ごと。完了・取消にしたタスク候補も同じ色で、文字だけ渡す） */
export function TaskStateBadge({ state, label = TASK_STATE_LABELS[state] }: { state: TaskState; label?: string }) {
  return (
    <Tag className="chat-task-state" data-task-state={state} data-task-turn={taskTurnOf(state)}>
      {label}
    </Tag>
  );
}

/** タスクの状態のチップ（押せる。色はバッジと同じ。children は状態の文の後ろに添えるもの（メニューを開く印など）） */
export function TaskStateChip({ state, className, children, ...rest }: { state: TaskState } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <TagButton className={cx("chat-task-state chat-task-state-chip", className)} data-task-state={state} data-task-turn={taskTurnOf(state)} {...rest}>
      {TASK_STATE_LABELS[state]}
      {children}
    </TagButton>
  );
}

/**
 * タスクの状態のまとまりのバッジ（ボードのタスクの状態の列の見出し。名前と数を、その状態の色のバッジ ToneChip に入れる）。
 * state が null はタスクなしの列（灰）。色はタスクの状態のバッジと同じ
 */
export function TaskStateTone({ state, count }: { state: TaskState | null; count?: number }) {
  return (
    <span className="chat-task-tone" data-task-state={state ?? undefined} data-task-turn={state === null ? undefined : taskTurnOf(state)}>
      <ToneChip className="chat-task-tone-chip" icon={<ClipboardList size={12} aria-hidden />} label={state === null ? NO_TASK_LABEL : TASK_STATE_LABELS[state]} count={count} />
    </span>
  );
}
