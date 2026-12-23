import { FolderPlus, Pencil, Plus } from "lucide-react";
import type { MouseEvent } from "react";
import { slotLabel, type GroupSlot } from "@shared/projects/groups";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { createProjectGroup, renameProjectGroup } from "./groups/groupActions";
import { openNewProject } from "./new/openNewProject";

/**
 * プロジェクトのグループの見出しの右クリックのメニュー（No Project Group は名前を変えられないので、作る操作だけ）。
 * open に右クリックのイベントを渡し、element を描く
 */
export function useProjectGroupMenu() {
  const menu = useContextMenu<{ slot: GroupSlot }>();
  const shown = menu.menu;
  const slot = shown?.value.slot ?? null;
  return {
    open: (e: MouseEvent, at: GroupSlot) => menu.open(e, { slot: at }),
    element: shown && (
      <PopupMenu at={shown.at} label={`${slotLabel(slot)} のメニュー`} onClose={menu.close}>
        <MenuItem onSelect={() => openNewProject(slot ? { groupId: slot.id } : {})}>
          <FolderPlus size={14} /> {slot ? "このグループに新しいプロジェクト…" : "新しいプロジェクト…"}
        </MenuItem>
        <div className="menu-separator" role="separator" />
        {slot && (
          <MenuItem onSelect={() => void renameProjectGroup(slot)}>
            <Pencil size={14} /> 名前を変更…
          </MenuItem>
        )}
        <MenuItem onSelect={() => void createProjectGroup()}>
          <Plus size={14} /> 新しいグループ…
        </MenuItem>
      </PopupMenu>
    ),
  };
}
