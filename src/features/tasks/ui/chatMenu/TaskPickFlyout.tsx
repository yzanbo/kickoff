import { Check } from "lucide-react";
import { useState } from "react";
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { pickerKeys } from "@/foundation/ui/kit/keys";
import { MenuFlyout } from "@/foundation/ui/kit/MenuFlyout";
import { useTaskBoard } from "@/features/tasks/ui/stores";
import { tasksToPick } from "@/features/tasks/ui/taskChatModel";

/**
 * チャットの右クリックの「タスクにつなぐ…」の横に開く、タスクを選ぶ一覧: 上に探す欄（番号・名前。決めるキーで先頭を選ぶ）、その下にタスク
 * （タスクの一覧と同じ並び。探していなければ済・取消は出さない）。いまつながっているタスクにチェック（選んでも何もしない）。
 * 置き場所・↑↓・← で戻るは MenuFlyout
 */
export function TaskPickFlyout({
  anchor,
  projectId,
  current,
  onPick,
  onBack,
}: {
  /** 開いた項目（この横に出す。右に入らなければ左） */
  anchor: HTMLElement;
  projectId: number;
  /** いまつながっているタスクの番号（つながっていなければ null） */
  current: number | null;
  onPick: (task: TaskSummary) => void;
  /** ← で一覧を閉じて項目に戻る */
  onBack: () => void;
}) {
  const board = useTaskBoard(projectId);
  const [query, setQuery] = useState("");
  const { shown, closedHidden } = tasksToPick(board.data?.tasks ?? [], query);
  const pick = (task: TaskSummary) => (task.number === current ? onBack() : onPick(task));
  const searching = query.trim() !== "";
  return (
    <MenuFlyout anchor={anchor} label="つなぐタスク" className="project-pick" onBack={onBack}>
      <input
        className="project-pick-search"
        type="text"
        value={query}
        autoFocus
        placeholder="番号・名前で探す"
        aria-label="つなぐタスクを探す"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (!matchKeyOf(e, pickerKeys.pick) || !shown[0]) return;
          e.preventDefault();
          pick(shown[0]);
        }}
      />
      <div className="project-pick-list">
        {!board.data && <div className="menu-label">{board.error ?? "読み込み中…"}</div>}
        {board.data && shown.length === 0 && <div className="menu-label">{searching ? "合うタスクはありません" : "進めているタスクはありません"}</div>}
        {shown.map((t) => (
          <button key={t.number} role="menuitemradio" aria-checked={t.number === current} onClick={() => pick(t)}>
            <span className="project-switch-item">
              {formatTaskNumber(t.number)} {t.name}
            </span>
            <span className="menu-item-note">{TASK_STATE_LABELS[t.state]}</span>
            {t.number === current && <Check size={14} className="project-pick-check" aria-hidden />}
          </button>
        ))}
      </div>
      {closedHidden > 0 && <div className="menu-label">済・取消の {closedHidden} 件は、探すと出ます</div>}
    </MenuFlyout>
  );
}
