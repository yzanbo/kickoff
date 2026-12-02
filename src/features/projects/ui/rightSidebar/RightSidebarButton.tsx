import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { PaneButton } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { openSideWindow } from "./useRightSidebar";

/**
 * 画面の右上の、右サイドバーのボタン（LayoutToggles の右端。欄の開閉のボタン PaneButton）。アイコンを押すと既定の動き（設定 sideButtonAction）をする。
 * ▾ はアイコンの左なので、アイコンは右端のアイコンの列と同じ縦の線に乗る（LayoutToggles.css）。別ウィンドウを開けない画面（ブラウザで開いたもの）は開閉だけ。
 * inWindow: 右サイドバーを別ウィンドウへ移している間
 */
export function RightSidebarButton({ open, inWindow, keys, onToggle }: { open: boolean; inWindow: boolean; keys: string | null; onToggle: () => void }) {
  const [action, setAction] = useSetting(storage.settings.sideButtonAction);
  return (
    <PaneButton
      name="右サイドバー"
      open={open}
      inWindow={inWindow}
      keys={keys}
      action={action}
      onActionChange={setAction}
      onToggle={onToggle}
      onWindow={canPopout() ? openSideWindow : undefined}
      openIcon={PanelRightOpen}
      closeIcon={PanelRightClose}
    />
  );
}
