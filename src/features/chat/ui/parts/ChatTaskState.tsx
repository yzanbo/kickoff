import "./ChatTaskState.css";
import type { ButtonHTMLAttributes } from "react";
import { ClipboardList } from "lucide-react";
import { NO_TASK_LABEL, shortTaskStateLabel, TASK_PHASE_LABELS, TASK_STATE_LABELS, taskTurnOf, type TaskPhase, type TaskState } from "@shared/chat/chatTask";
import { Tag, TagButton } from "@/foundation/ui/kit/Tag";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * タスクの状態のバッジ（見るだけ。色は誰の番ごと。完了・取消にしたタスク候補も同じ色で、文字だけ渡す）。
 * 長い名前は shortTaskStateLabel で省き、全文を乗せた文に出す
 */
export function TaskStateBadge({ state, label = TASK_STATE_LABELS[state] }: { state: TaskState; label?: string }) {
  const text = shortTaskStateLabel(label);
  return (
    <Tag className="chat-task-state" data-task-state={state} data-task-turn={taskTurnOf(state)} data-tip={text === label ? undefined : label}>
      {text}
    </Tag>
  );
}

/**
 * タスクの状態のチップ（押せる。色はバッジと同じ。children は状態の文の後ろに添えるもの（メニューを開く印など））。
 * 長い名前はバッジと同じに省き、全文は乗せた文の見出しに出す（説明 data-tip は押すと何をするかで、使う所が渡す）
 */
export function TaskStateChip({ state, className, children, ...rest }: { state: TaskState } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const label = TASK_STATE_LABELS[state];
  const text = shortTaskStateLabel(label);
  return (
    <TagButton
      className={cx("chat-task-state chat-task-state-chip", className)}
      data-task-state={state}
      data-task-turn={taskTurnOf(state)}
      data-tip-title={text === label ? undefined : label}
      {...rest}
    >
      {text}
      {children}
    </TagButton>
  );
}

/**
 * タスクの大グループのまとまりのバッジ（ボードのタスクの状態の列の見出し。名前と数を ToneChip に入れる）。phase が null はタスクなしの列。
 * 色は .css の data-task-phase で決める（仕様・設計・実装・レビューは誰の番の違う状態が混ざるので、誰の番の色を付けない）
 */
export function TaskPhaseTone({ phase, count }: { phase: TaskPhase | null; count?: number }) {
  return (
    <span className="chat-task-tone" data-task-phase={phase ?? "none"}>
      <ToneChip className="chat-task-tone-chip" icon={<ClipboardList size={12} aria-hidden />} label={phase === null ? NO_TASK_LABEL : TASK_PHASE_LABELS[phase]} count={count} />
    </span>
  );
}
