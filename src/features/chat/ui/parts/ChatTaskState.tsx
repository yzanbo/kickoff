import "./ChatTaskState.css";
import type { ButtonHTMLAttributes } from "react";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { Tag, TagButton } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";

/** タスクの状態のバッジ（見るだけ。色は状態ごと。受け箱の済・取消の候補も同じ色で、文字だけ渡す） */
export function TaskStateBadge({ state, label = TASK_STATE_LABELS[state] }: { state: TaskState; label?: string }) {
  return (
    <Tag className="chat-task-state" data-task-state={state}>
      {label}
    </Tag>
  );
}

/** タスクの状態のチップ（押せる。色はバッジと同じ。children は状態の文の後ろに添えるもの（メニューを開く印など）） */
export function TaskStateChip({ state, className, children, ...rest }: { state: TaskState } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <TagButton className={cx("chat-task-state chat-task-state-chip", className)} data-task-state={state} {...rest}>
      {TASK_STATE_LABELS[state]}
      {children}
    </TagButton>
  );
}
