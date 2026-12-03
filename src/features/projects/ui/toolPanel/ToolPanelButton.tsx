import { PanelBottom, PanelBottomDashed, PanelLeft, PanelLeftDashed, PanelRightClose, PanelRightOpen, PanelTopClose, PanelTopOpen, type LucideIcon } from "lucide-react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { openToolPanelWindow, useToolPanelPosition } from "./useToolPanel";
import { ToolPanelPositionMenu } from "./ToolPanelPositionMenu";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";

/**
 * 開く・閉じるのアイコン（いま出している辺の向き）。左と下は、左のサイドバー・ターミナルの開閉（矢印付き）と同じ形になるので、
 * 形を変えて見分ける（閉じている間は欄が点線、開いている間は欄が塗られた形）
 */
const TOGGLE_ICONS: Record<ToolPanelPosition, { open: LucideIcon; close: LucideIcon }> = {
  right: { open: PanelRightOpen, close: PanelRightClose },
  top: { open: PanelTopOpen, close: PanelTopClose },
  left: { open: PanelLeftDashed, close: PanelLeft },
  bottom: { open: PanelBottomDashed, close: PanelBottom },
};

/**
 * 画面の右上の、ツールパネルのボタン（LayoutToggles の右端。欄の開閉のボタン PaneButton）。アイコンを押すと既定の動き（設定 sideButtonAction）をする。
 * どこに置いてもボタンは右上のまま、アイコンの向きだけ置いた辺に合わせる。▾ には置く位置の選び直しもある。
 * 右に置いたときは、▾ がアイコンの左なので、アイコンはツールバーと同じ縦の線に乗る（LayoutToggles.css）。別ウィンドウを開けない画面（ブラウザで開いたもの）は開閉と位置だけ。
 * inWindow: ツールパネルを別ウィンドウへ移している間
 */
export function ToolPanelButton({ open, inWindow, keys, onToggle }: { open: boolean; inWindow: boolean; keys: string | null; onToggle: () => void }) {
  const [action, setAction] = useSetting(storage.settings.sideButtonAction);
  const icons = TOGGLE_ICONS[useToolPanelPosition().shown];
  return (
    <PaneButton
      name="ツールパネル"
      open={open}
      inWindow={inWindow}
      keys={keys}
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
