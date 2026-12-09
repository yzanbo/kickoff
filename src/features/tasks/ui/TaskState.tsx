import "./TaskState.css";
import type { ButtonHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { Tag, TagButton } from "@/foundation/ui/kit/Tag";

/** 状態のバッジ（見るだけ。色は状態ごと。受け箱の済・取消の候補も同じ色で、文字だけ渡す） */
export function TaskStateBadge({ state, label = TASK_STATE_LABELS[state] }: { state: TaskState; label?: string }) {
  return (
    <Tag className="task-state" data-task-state={state}>
      {label}
    </Tag>
  );
}

/** 状態のチップ（押すと移す先のメニューを開く。1 件の画面の見出し） */
export function TaskStateChip({ state, open, ...rest }: { state: TaskState; open: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  return (
    <TagButton className="task-state task-state-chip" data-task-state={state} aria-haspopup="menu" aria-expanded={open} {...rest}>
      {TASK_STATE_LABELS[state]}
      <ChevronDown size={11} aria-hidden />
    </TagButton>
  );
}
