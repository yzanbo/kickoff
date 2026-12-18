import type { TaskSummary } from "@shared/tasks/types";
import { MenuEmpty } from "@/foundation/ui/kit/menuParts";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
import { stateMenuOf } from "@/features/tasks/ui/taskStateModel";

/**
 * 状態のメニューの中身（1 件の画面の状態のチップと、一覧の行の右クリックの「状態を移す」で同じ）。移す操作を並べ、押せないものは理由を乗せたときに出す。
 * ロック中は項目を出さず、押せない知らせの文だけにする（stateMenuOf）
 */
export function TaskStateMenuItems({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const menu = stateMenuOf(task);
  if (menu.kind === "locked") return <MenuEmpty>{menu.notice}</MenuEmpty>;
  return menu.actions.map((action) => (
    <MenuItem key={action.to} disabled={action.disabled !== null} title={action.disabled ?? undefined} onSelect={() => void moveTaskState(projectId, task, action, action.via ?? "menu")}>
      {action.label}
    </MenuItem>
  ));
}
