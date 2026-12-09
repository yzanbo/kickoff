import type { InboxItem, TaskSummary } from "@shared/tasks/types";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { deleteTask, moveTaskState, setInboxState, trashInboxItem } from "@/features/tasks/ui/taskActions";
import { stateActionsOf, taskTitle } from "@/features/tasks/ui/taskStateModel";
import type { TaskListState } from "./useTaskList";

/** タスクの行の右クリック: 開く・状態を移す・消す */
function TaskItems({ s, task }: { s: TaskListState; task: TaskSummary }) {
  const { projectId } = s;
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openTask(task.number)}>
        開く
      </MenuItem>,
      <MenuSub key="state" label="状態を移す" menuLabel="状態を移す">
        {stateActionsOf(task).map((action) => (
          <MenuItem key={action.kind} disabled={action.disabled !== null} title={action.disabled ?? undefined} onSelect={() => void moveTaskState(projectId, task, action)}>
            {action.label}
          </MenuItem>
        ))}
      </MenuSub>,
    ],
    [
      <MenuItem key="delete" danger onSelect={() => void deleteTask(projectId, task)}>
        消す…
      </MenuItem>,
    ],
  ]);
}

/** 受け箱の候補の右クリック: 開く・タスクにする・済にする・取消にする（済・取消なら受け箱に戻す）・ゴミ箱に入れる */
function InboxItems({ s, item }: { s: TaskListState; item: InboxItem }) {
  const { projectId } = s;
  const open = item.state === "open";
  return menuGroups([
    [
      <MenuItem key="open" onSelect={() => s.openInbox(item)}>
        開く
      </MenuItem>,
    ],
    open
      ? [
          <MenuItem key="task" onSelect={() => void s.makeTask(item)}>
            タスクにする
          </MenuItem>,
          <MenuItem key="done" onSelect={() => void setInboxState(projectId, item, "done")}>
            済にする
          </MenuItem>,
          <MenuItem key="cancel" onSelect={() => void setInboxState(projectId, item, "cancelled")}>
            取消にする…
          </MenuItem>,
        ]
      : [
          <MenuItem key="restore" onSelect={() => void setInboxState(projectId, item, "open")}>
            受け箱に戻す
          </MenuItem>,
        ],
    [
      <MenuItem key="trash" danger onSelect={() => void trashInboxItem(projectId, item)}>
        ゴミ箱に入れる…
      </MenuItem>,
    ],
  ]);
}

/** 一覧の行の右クリックのメニュー */
export function TaskListMenu({ s }: { s: TaskListState }) {
  const { menu } = s.menu;
  if (!menu) return null;
  const target = menu.value;
  return (
    <PopupMenu at={menu.at} label={target.kind === "task" ? `タスク「${taskTitle(target.task)}」` : `候補「${target.item.name}」`} onClose={s.menu.close}>
      {target.kind === "task" ? <TaskItems s={s} task={target.task} /> : <InboxItems s={s} item={target.item} />}
    </PopupMenu>
  );
}
