import "./GroupFilterRow.css";
import { ChevronDown, Plus, X } from "lucide-react";
import { groupSlots, slotLabel } from "@shared/projects/groups";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuEmpty } from "@/foundation/ui/kit/menuParts";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { createProjectGroup, useProjectGroupFilter, useProjectGroupMenu, useProjectGroups, useSlotReorder } from "@/features/projects/ui";

/**
 * 見出しの 2 行目「グループ」: 押すとメニューで、出すプロジェクトのグループを選ぶ（いくつでも選べ、続けて選べるよう閉じない）。
 * メニューの並びはサイドバーの見出しと同じ（No Project Group も入る）で、ドラッグで並べ替え、右クリックで名前の変更・削除ができる。
 * スライドの形には見出しがないので、グループの操作はここが入口になる。最初のグループも作れるよう、グループが 1 つもなくても出す。
 * 値はサイドバー・全プロジェクトの画面・⌘⇧A・プロジェクトの切り替えで共通（useProjectGroupFilter）
 */
export function GroupFilterRow() {
  const filter = useProjectGroupFilter();
  const { layout } = useProjectGroups();
  const reorder = useSlotReorder();
  const menu = useContextMenu();
  const groupMenu = useProjectGroupMenu();
  const names = filter.active ? filter.names.join("、") : "すべて";
  const hasGroups = layout.groups.length > 0;
  return (
    <div className="group-filter-row" role="group" aria-label="プロジェクトのグループで絞り込む">
      <span className="group-filter-label">グループ</span>
      <button
        type="button"
        className={cx("group-filter-button pill", filter.active && "on")}
        title={`出すプロジェクトのグループ: ${names}（押して選ぶ・グループを作る・並べ替える）`}
        aria-label={`出すプロジェクトのグループ: ${names}`}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        onClick={menu.toggle}
      >
        <span className="group-filter-names">{names}</span>
        <ChevronDown size={11} aria-hidden />
      </button>
      {filter.active && <IconButton size="xs" icon={X} iconSize={12} label="グループの絞り込みを外す" onClick={filter.clear} />}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} className="group-filter-menu" label="プロジェクトのグループ" ignore=".group-filter-button" onClose={menu.close}>
          {hasGroups ? (
            <MenuItem checked={!filter.active} onSelect={filter.clear}>
              すべて
            </MenuItem>
          ) : (
            <MenuEmpty>グループはまだありません</MenuEmpty>
          )}
          {hasGroups &&
            groupSlots(layout).map((slot) => {
              const id = slot?.id ?? null;
              return (
                <MenuItem
                  key={id ?? "none"}
                  checked={filter.selected.includes(id)}
                  keepOpen
                  title={slot ? "ドラッグで並べ替え・右クリックで名前の変更と削除" : "どのグループにも入れていないプロジェクト（ドラッグで並べ替え）"}
                  onSelect={() => filter.toggle(id)}
                  buttonProps={{
                    draggable: true,
                    ...reorder.handle(slot),
                    ...reorder.itemProps(slot),
                    onContextMenu: (e) => {
                      menu.close();
                      groupMenu.open(e, slot);
                    },
                  }}
                >
                  {slotLabel(slot)}
                </MenuItem>
              );
            })}
          <div className="menu-separator" role="separator" />
          <MenuItem onSelect={() => void createProjectGroup()}>
            <Plus size={14} aria-hidden /> 新しいグループ…
          </MenuItem>
        </PopupMenu>
      )}
      {groupMenu.element}
    </div>
  );
}
