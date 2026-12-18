import { Fragment } from "react";
import type { TaskSummary } from "@shared/tasks/types";
import { MenuEmpty, MenuSeparator } from "@/foundation/ui/kit/menuParts";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
import { stateMenuOf } from "@/features/tasks/ui/taskStateModel";

/**
 * 状態のメニューの中身（1 件の画面の状態のチップと、一覧の行の右クリックの「状態を移す」で同じ）。大グループの小見出しの下に移す操作を並べ（見出しのない組は線で区切る）、
 * いまの状態には ✓ を付ける。押せないものは理由を乗せたときに出す。ロック中は項目を出さず、押せない知らせの文だけにする（stateMenuOf）
 */
export function TaskStateMenuItems({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const menu = stateMenuOf(task);
  if (menu.kind === "locked") return <MenuEmpty>{menu.notice}</MenuEmpty>;
  return menu.groups.map((group, i) => (
    <Fragment key={group.label ?? `group-${i}`}>
      {group.label !== null ? <div className="menu-label">{group.label}</div> : i > 0 && <MenuSeparator />}
      {group.actions.map((action) => (
        <MenuItem
          key={action.to}
          checked={action.current}
          radio
          disabled={action.disabled !== null}
          title={action.disabled ?? undefined}
          onSelect={() => void moveTaskState(projectId, task, action, action.via ?? "menu")}
        >
          {action.label}
        </MenuItem>
      ))}
    </Fragment>
  ));
}
