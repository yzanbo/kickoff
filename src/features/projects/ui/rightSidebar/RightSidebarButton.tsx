import { AppWindow, Check, ChevronDown, PanelRightClose, PanelRightOpen } from "lucide-react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { storage } from "@/features/projects/ui/storage";
import { SIDE_BUTTON_ACTION_LABELS, SIDE_BUTTON_ACTIONS } from "@/features/projects/ui/sideButtonAction";
import { openSideWindow } from "./useRightSidebar";

/**
 * 画面の右上の、右サイドバーのボタン（LayoutToggles の右端）。アイコンを押すと既定の動き（開閉する / 別ウィンドウで開く。設定 sideButtonAction）をし、
 * 横の ▾ か右クリックで、開閉・別ウィンドウ・既定の動きの切り替えのメニューを開く（.panel-split-button）。
 * ▾ はアイコンの左に置く（アイコンを右端のアイコンの列と同じ縦の線に乗せるため。LayoutToggles.css）。別ウィンドウを開けない画面（ブラウザで開いたもの）は開閉だけ。
 * inWindow: 右サイドバーを別ウィンドウへ移している間（開閉も別ウィンドウも、そのウィンドウを前に出す）
 */
export function RightSidebarButton({ open, inWindow, keys, onToggle }: { open: boolean; inWindow: boolean; keys: string | null; onToggle: () => void }) {
  const [stored, setAction] = useSetting(storage.settings.sideButtonAction);
  const menu = useContextMenu({ align: "end" });
  const popout = canPopout();
  const action = popout ? stored : "toggle";
  const toggleLabel = inWindow ? "別ウィンドウの右サイドバーを前に出す" : open ? "右サイドバーを閉じる" : "右サイドバーを開く";
  const windowLabel = inWindow ? "別ウィンドウの右サイドバーを前に出す" : "右サイドバーを別ウィンドウで開く";
  const label = action === "window" ? windowLabel : toggleLabel;
  // 開閉にはショートカット（⌥⌘B）を添える（キーを外していれば添えない）
  const withKeys = (text: string) => (keys ? `${text}（${keys}）` : text);
  return (
    <span className="panel-split-button" onContextMenu={popout ? (e) => menu.open(e) : undefined}>
      {popout && (
        <IconButton
          icon={ChevronDown}
          label="右サイドバーの開き方"
          title="開閉する・別ウィンドウで開く・押したときの既定の動きを選ぶ（右クリックでも開く）"
          iconSize={12}
          className="panel-open-with side-button-more"
          aria-haspopup="menu"
          aria-expanded={Boolean(menu.menu)}
          onClick={(e) => menu.toggle(e)}
        />
      )}
      <IconButton
        icon={action === "window" ? AppWindow : open ? PanelRightClose : PanelRightOpen}
        iconSize={15}
        label={label}
        title={action === "toggle" ? withKeys(label) : label}
        aria-pressed={open}
        active={open}
        onClick={action === "window" ? openSideWindow : onToggle}
      />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="右サイドバーの開き方" ignore=".side-button-more" onClose={menu.close}>
          <MenuItem title={withKeys(toggleLabel)} onSelect={onToggle}>
            {open && !inWindow ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />} {toggleLabel}
          </MenuItem>
          <MenuItem title={windowLabel} onSelect={openSideWindow}>
            <AppWindow size={14} /> {windowLabel}
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <MenuSub label="既定の動き" menuLabel="アイコンを押したときの既定の動き">
            {SIDE_BUTTON_ACTIONS.map((value) => (
              <MenuItem key={value} role="menuitemradio" checked={stored === value} title={`アイコンを押したら${SIDE_BUTTON_ACTION_LABELS[value]}`} onSelect={() => setAction(value)}>
                <span className="project-switch-item">{SIDE_BUTTON_ACTION_LABELS[value]}</span>
                {stored === value && <Check size={14} aria-hidden />}
              </MenuItem>
            ))}
          </MenuSub>
        </PopupMenu>
      )}
    </span>
  );
}
