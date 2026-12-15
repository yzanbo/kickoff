import { AlertTriangle, CheckCircle2, Circle, CircleDot, CircleSlash } from "lucide-react";
import { cx } from "@/foundation/ui/lib/cx";
import { Tag } from "@/foundation/ui/kit/Tag";
import { TODO_STATUS_LABELS, type TodoStatus } from "@shared/ai/todoStatus";
import type { TodoItem } from "@shared/chat/todoList";

const STATUS_ICONS: Record<TodoStatus, typeof Circle> = {
  pending: Circle,
  in_progress: CircleDot,
  completed: CheckCircle2,
  failed: AlertTriangle,
  cancelled: CircleSlash,
};

export interface TodoRowProps {
  todo: TodoItem;
  busy?: boolean;
  submitting?: boolean;
  onAskFix?: (todo: TodoItem) => void;
  onMarkDone?: (todo: TodoItem) => void;
  onRevert?: (todo: TodoItem) => void;
}

/**
 * ToDo の 1 行。補足の詳しい説明（description）は行に乗せたときの説明にだけ出す。
 * できなかった項目には「直すよう頼む」「できたにする」、手で完了・隠した項目には「戻す」を乗せたときに出す
 */
export function TodoRow({ todo, busy = false, submitting = false, onAskFix, onMarkDone, onRevert }: TodoRowProps) {
  const Icon = STATUS_ICONS[todo.status];
  const canResolve = todo.status === "failed" && !todo.manual && (onAskFix || onMarkDone);
  const canRevert = Boolean(todo.manual && onRevert);
  const disabled = busy || submitting;

  return (
    <div className={cx("todo-row", `todo-${todo.status}`)} title={todo.description || undefined}>
      <Icon size={15} className="todo-icon" aria-label={TODO_STATUS_LABELS[todo.status]} />
      <span className="todo-text">{todo.status === "in_progress" ? (todo.activeForm ?? todo.content) : todo.content}</span>
      {todo.manual === "done" && <Tag className="todo-manual-badge">手で</Tag>}
      {(canResolve || canRevert) && (
        <span className="todo-row-actions">
          {canResolve && onAskFix && (
            <button
              type="button"
              className="todo-row-btn"
              title="直すよう頼む文を入力欄に入れる（送るのは自分）"
              onClick={() => onAskFix(todo)}
            >
              直すよう頼む
            </button>
          )}
          {canResolve && onMarkDone && (
            <button
              type="button"
              className="todo-row-btn"
              disabled={disabled}
              title={busy ? "作業中は変更できません" : "Kickoff の中だけで完了にする（AI には知らせません）"}
              onClick={() => onMarkDone(todo)}
            >
              できたにする
            </button>
          )}
          {canRevert && onRevert && (
            <button
              type="button"
              className="todo-row-btn"
              disabled={disabled}
              title={busy ? "作業中は変更できません" : "できなかったに戻す"}
              onClick={() => onRevert(todo)}
            >
              戻す
            </button>
          )}
        </span>
      )}
    </div>
  );
}
