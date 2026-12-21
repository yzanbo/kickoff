import { canPopout } from "@/foundation/ui/navigation/popout";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { openToolPanelWindow } from "./useToolPanel";
import { ToolPanelPositionMenu } from "./ToolPanelPositionMenu";
import { TOGGLE_ICONS } from "./ToolPanelIcons";
import { TOGGLE_TOOL_PANEL_COMMAND_ID } from "./toolViewKeys";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";

/**
 * 画面の右上の、ツールパネルのボタン（LayoutToggles の右端。欄の開閉のボタン PaneButton）。アイコンを押すと既定の動き（設定 sideButtonAction）をする。
 * どこに置いてもボタンは右上のまま、アイコンの向きだけ置いた辺に合わせる。▾ には置く位置の選び直しもある。
 * 右に置いたときは、▾ がアイコンの左なので、アイコンはツールバーと同じ縦の線に乗る（LayoutToggles.css）。別ウィンドウを開けない画面（ブラウザで開いたもの）は開閉と位置だけ。
 * inWindow: ツールパネルを別ウィンドウへ移している間
 */
export function ToolPanelButton({ open, inWindow, shown, onToggle }: { open: boolean; inWindow: boolean; shown: ToolPanelPosition; onToggle: () => void }) {
  const [action, setAction] = useSetting(storage.settings.sideButtonAction);
  const icons = TOGGLE_ICONS[shown];
  return (
    <PaneButton
      name="ツールパネル"
      open={open}
      inWindow={inWindow}
      command={TOGGLE_TOOL_PANEL_COMMAND_ID}
      action={action}
      onActionChange={setAction}
      onToggle={onToggle}
      onWindow={canPopout() ? openToolPanelWindow : undefined}
      openIcon={icons.open}
      closeIcon={icons.close}
      menuItems={<ToolPanelPositionMenu />}
    />
  );
}
