import { Fragment } from "react";
import { MessageSquare } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { MenuEmpty, MenuSeparator } from "@/foundation/ui/kit/menuParts";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { openLockChat } from "@/features/tasks/ui/openLockChat";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
import { stateMenuOf, type StateAction } from "@/features/tasks/ui/taskStateModel";

/**
 * 状態のメニューの中身（1 件の画面の状態のチップと、一覧の行の右クリックの「状態を移す」で同じ）。大グループの小見出しの下に移す操作を並べ（見出しのない組は線で区切る）、
 * いまの状態には ✓ を付ける。押せないものは理由を乗せたときに出す。ロック中は移す項目を出さず、押せない知らせの文と、ロックしているチャットを
 * 開く項目だけにする（stateMenuOf）。onDoneChecking は完了確認へ移したあとに呼ぶ（続けて結果を確かめるので、一覧からは 1 件の画面を開く）
 */
export function TaskStateMenuItems({ projectId, task, onDoneChecking }: { projectId: number; task: TaskSummary; onDoneChecking?: () => void }) {
  const menu = stateMenuOf(task);
  const move = async (action: StateAction): Promise<void> => {
    const moved = await moveTaskState(projectId, task, action, action.via ?? "menu");
    if (moved?.task.state === "done_checking") onDoneChecking?.();
  };
  if (menu.kind === "locked") {
    const { chatId } = menu.open;
    return (
      <>
        <MenuEmpty>{menu.notice}</MenuEmpty>
        <MenuSeparator />
        <MenuItem onSelect={() => void openLockChat(projectId, task, chatId)}>
          <MessageSquare size={14} aria-hidden /> {menu.open.label}
        </MenuItem>
      </>
    );
  }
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
          onSelect={() => void move(action)}
        >
          {action.label}
        </MenuItem>
      ))}
    </Fragment>
  ));
}
