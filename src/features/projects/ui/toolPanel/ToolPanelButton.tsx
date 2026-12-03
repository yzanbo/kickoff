import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { openToolPanelWindow } from "./useToolPanel";

/**
 * 画面の右上の、ツールパネルのボタン（LayoutToggles の右端。欄の開閉のボタン PaneButton）。アイコンを押すと既定の動き（設定 sideButtonAction）をする。
 * ▾ はアイコンの左なので、アイコンはツールバーと同じ縦の線に乗る（LayoutToggles.css）。別ウィンドウを開けない画面（ブラウザで開いたもの）は開閉だけ。
 * inWindow: ツールパネルを別ウィンドウへ移している間
 */
export function ToolPanelButton({ open, inWindow, keys, onToggle }: { open: boolean; inWindow: boolean; keys: string | null; onToggle: () => void }) {
  const [action, setAction] = useSetting(storage.settings.sideButtonAction);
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
      openIcon={PanelRightOpen}
      closeIcon={PanelRightClose}
    />
  );
}
