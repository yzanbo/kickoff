import type { ReactNode } from "react";
import { AppWindow, Check, ChevronDown, type LucideIcon } from "lucide-react";
import { PANE_BUTTON_ACTION_LABELS, PANE_BUTTON_ACTIONS, type PaneButtonAction } from "@shared/foundation/paneButton";
import type { CommandTarget } from "@/foundation/ui/commands";
import { IconButton, type IconButtonSize } from "@/foundation/ui/kit/IconButton";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { cx } from "@/foundation/ui/lib/cx";

interface PaneButtonProps {
  /** 欄の呼び名（「ツールパネル」「サイドバー」。ボタンとメニューの文言に入れる） */
  name: string;
  open: boolean;
  /** 欄を別ウィンドウへ移している間（開閉も別ウィンドウも、そのウィンドウを前に出す） */
  inWindow?: boolean;
  /** 開閉の操作（キーの登録の一覧の id。アイコンが開閉するときの説明とメニューの開閉の項目に、いまのキーを添える） */
  command: CommandTarget;
  /** アイコンを押したときの既定の動き（持ち主の機能の保存）と、メニューで選び直したとき */
  action: PaneButtonAction;
  onActionChange(action: PaneButtonAction): void;
  onToggle(): void;
  /** 別ウィンドウで開く（開けない画面 = ブラウザで開いたものでは渡さない。そのときは開閉だけのボタン） */
  onWindow?: () => void;
  /** 開く・閉じるのアイコン（閉じていれば開く向き、開いていれば閉じる向き） */
  openIcon: LucideIcon;
  closeIcon: LucideIcon;
  /** メニューの後ろに足す項目（持ち主の機能の設定。ツールパネルの位置など）。あれば別ウィンドウを開けない画面でも ▾ を出す */
  menuItems?: ReactNode;
  size?: IconButtonSize;
  className?: string;
}

/**
 * 欄の開閉のボタン（.panel-split-button）。アイコンは既定の動き（開閉する / 別ウィンドウで開く）をし、横の ▾ か右クリックで
 * 開閉・別ウィンドウ・既定の動きの切り替えのメニューを開く。▾ はアイコンの左（アイコンの位置を、▾ のない開閉のボタンと同じにするため）
 */
export function PaneButton({ name, open, inWindow = false, command, action, onActionChange, onToggle, onWindow, openIcon, closeIcon, menuItems, size, className }: PaneButtonProps) {
  const menu = useContextMenu({ align: "end" });
  const hasMenu = Boolean(onWindow) || menuItems !== undefined;
  const effective = onWindow ? action : "toggle";
  const front = `別ウィンドウの${name}を前に出す`;
  const toggleLabel = inWindow ? front : open ? `${name}を閉じる` : `${name}を開く`;
  const windowLabel = inWindow ? front : `${name}を別ウィンドウで開く`;
  const label = effective === "window" ? windowLabel : toggleLabel;
  const ToggleIcon = open && !inWindow ? closeIcon : openIcon;
  return (
    <span className={cx("panel-split-button", className)} onContextMenu={hasMenu ? (e) => menu.open(e) : undefined}>
      {hasMenu && (
        <IconButton
          icon={ChevronDown}
          size={size}
          label={`${name}の開き方`}
          title={onWindow ? "開閉する・別ウィンドウで開く・押したときの既定の動きを選ぶ（右クリックでも開く）" : "開閉する・置き方を選ぶ（右クリックでも開く）"}
          iconSize={12}
          className="panel-open-with pane-button-more"
          aria-haspopup="menu"
          aria-expanded={Boolean(menu.menu)}
          onClick={(e) => menu.toggle(e)}
        />
      )}
      <IconButton
        icon={effective === "window" ? AppWindow : ToggleIcon}
        size={size}
        iconSize={15}
        label={label}
        // 別ウィンドウで開くときは開閉のキーと違う動きなので、キーを添えない（移している間は、どちらもそのウィンドウを前に出す）
        command={effective === "toggle" || inWindow ? command : null}
        aria-pressed={open}
        active={open}
        onClick={effective === "window" ? onWindow : onToggle}
      />
      {menu.menu && hasMenu && (
        <PopupMenu at={menu.menu.at} label={`${name}の開き方`} ignore=".pane-button-more" onClose={menu.close}>
          <MenuItem title={toggleLabel} command={command} onSelect={onToggle}>
            <ToggleIcon size={14} /> {toggleLabel}
          </MenuItem>
          {onWindow && (
            <MenuItem title={windowLabel} onSelect={onWindow}>
              <AppWindow size={14} /> {windowLabel}
            </MenuItem>
          )}
          <div className="menu-separator" role="separator" />
          {onWindow && (
            <MenuSub label="既定の動き" menuLabel="アイコンを押したときの既定の動き">
              {PANE_BUTTON_ACTIONS.map((value) => (
                <MenuItem key={value} role="menuitemradio" checked={action === value} title={`アイコンを押したら${PANE_BUTTON_ACTION_LABELS[value]}`} onSelect={() => onActionChange(value)}>
                  <span className="project-switch-item">{PANE_BUTTON_ACTION_LABELS[value]}</span>
                  {action === value && <Check size={14} aria-hidden />}
                </MenuItem>
              ))}
            </MenuSub>
          )}
          {menuItems}
        </PopupMenu>
      )}
    </span>
  );
}
