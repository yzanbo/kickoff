import "./TaskHeader.css";
import { useState } from "react";
import { ArrowLeft, ChevronDown, Ellipsis } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { TASK_NAME_MAX, type TaskSummary } from "@shared/tasks/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { TaskStateChip } from "@/features/chat/ui";
import { deleteTask, moveTaskState, renameTask } from "@/features/tasks/ui/taskActions";
import { FixBadge } from "@/features/tasks/ui/parts/FixBadge";
import { NoFindingsBadge } from "@/features/tasks/ui/parts/NoFindingsBadge";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { stateActionsOf } from "@/features/tasks/ui/taskStateModel";

/**
 * 1 件の画面の見出し: 一覧へ戻る・番号と名前（ダブルクリック・「…」で名前を変える）・「直し」と「指摘なし」のバッジ・状態のチップ（押すと移す先のメニュー）・
 * 「…」（名前を変える・消す）
 */
export function TaskHeader({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const { projectId } = nav;
  const [renaming, setRenaming] = useState(false);
  const stateMenu = useContextMenu();
  const moreMenu = useContextMenu({ align: "end" });
  return (
    <div className="task-head">
      <IconButton icon={ArrowLeft} label="一覧へ戻る" onClick={nav.back} />
      <span className="task-head-number muted">{formatTaskNumber(task.number)}</span>
      {renaming ? (
        <InlineName
          className="task-head-name-field"
          initial={task.name}
          maxLength={TASK_NAME_MAX}
          onSubmit={(name) => {
            setRenaming(false);
            void renameTask(projectId, task, name);
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <h2 className="task-head-name" data-tip={`${task.name}（ダブルクリックで名前を変える）`} onDoubleClick={() => setRenaming(true)}>
          {task.name}
        </h2>
      )}
      <FixBadge count={task.fix_count} />
      <NoFindingsBadge task={task} />
      <TaskStateChip
        className="task-head-state"
        state={task.state}
        aria-haspopup="menu"
        aria-expanded={stateMenu.isOpen}
        data-tip="状態を移す"
        onClick={(e) => stateMenu.toggle(e)}
      >
        <ChevronDown size={11} aria-hidden />
      </TaskStateChip>
      <IconButton className="task-head-more" icon={Ellipsis} label="タスクの操作" aria-haspopup="menu" aria-expanded={moreMenu.isOpen} onClick={(e) => moreMenu.toggle(e)} />
      {stateMenu.menu && (
        <PopupMenu at={stateMenu.menu.at} label="状態を移す" ignore=".task-head-state" onClose={stateMenu.close}>
          {stateActionsOf(task).map((action) => (
            <MenuItem key={action.to} disabled={action.disabled !== null} title={action.disabled ?? undefined} onSelect={() => void moveTaskState(projectId, task, action, action.via ?? "menu")}>
              {action.label}
            </MenuItem>
          ))}
        </PopupMenu>
      )}
      {moreMenu.menu && (
        <PopupMenu at={moreMenu.menu.at} label="タスクの操作" ignore=".task-head-more" onClose={moreMenu.close}>
          <MenuItem onSelect={() => setRenaming(true)}>名前を変える</MenuItem>
          <MenuItem danger onSelect={() => void deleteTask(projectId, task).then((ok) => ok && nav.back())}>
            消す…
          </MenuItem>
        </PopupMenu>
      )}
    </div>
  );
}
