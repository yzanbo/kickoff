import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { ChatGroup } from "@shared/groups/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { menuGroups } from "@/foundation/ui/kit/menuParts";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";

/**
 * グループの「…」メニュー（新しいチャット・名前を変更・削除）。ホバーで表示が変わらないよう、「…」ボタンはいつも出しておき、
 * 見出しの右クリックでも同じメニューを開く。1 つの画面（サイドバーのプロジェクト・全プロジェクトのボードのグループの列）で 1 つ使う。
 * lead は、いちばん上に区切り線で分けて置く項目（呼ぶ側が渡す「新しいチャット」。そのグループに作る。見出しの鉛筆と同じ。始められない所では null）。
 * extra は区切り線の下に足す項目（サイドバーの「まとまりを色付きで表示」）。
 * 開くとき（右クリック・「…」）に渡す read は、lead の下に区切り線で分けて置く項目（上の機能が渡す「◯ 件を既読にする」。グループの中身は開く場所が知っているので、開くたびに渡す）
 */
export function useGroupMenu({
  lead,
  onRename,
  onDelete,
  extra,
}: {
  lead: (group: ChatGroup) => ReactNode;
  onRename: (group: ChatGroup) => void;
  onDelete: (group: ChatGroup) => void;
  extra?: ReactNode;
}) {
  // 「…」はボタンの右端にそろえて下に、右クリックは押した位置に開く
  const menuState = useContextMenu<{ group: ChatGroup; read?: ReactNode }>({ align: "end" });
  const open = menuState.menu;

  const openFor = (group: ChatGroup, e: MouseEvent, read?: ReactNode) => {
    e.stopPropagation();
    menuState.open(e, { group, read });
  };

  /** 見出しに置く「…」ボタン */
  const button = (group: ChatGroup, read?: ReactNode) => (
    <IconButton
      icon={Ellipsis}
      label={`${group.name} のメニュー`}
      title={`メニュー（${lead(group) ? "新しいチャット・" : ""}名前を変更・削除）`}
      className="group-menu-button"
      aria-haspopup="menu"
      aria-expanded={open?.value.group.id === group.id}
      onClick={(e) => {
        // 見出しを押したとき（開閉）に伝えない
        e.stopPropagation();
        if (open?.value.group.id === group.id) menuState.close();
        else menuState.openBelow(e, { group, read });
      }}
    />
  );

  const menu = open && (
    <PopupMenu at={open.at} ignore=".group-menu-button" onClose={menuState.close}>
      {menuGroups([
        [lead(open.value.group)],
        [open.value.read],
        [
          <MenuItem key="rename" onSelect={() => onRename(open.value.group)}>
            <Pencil size={14} /> 名前を変更
          </MenuItem>,
          <MenuItem key="delete" danger onSelect={() => onDelete(open.value.group)}>
            <Trash2 size={14} /> グループを削除
          </MenuItem>,
        ],
        [extra],
      ])}
    </PopupMenu>
  );

  return { button, menu, openFor };
}
