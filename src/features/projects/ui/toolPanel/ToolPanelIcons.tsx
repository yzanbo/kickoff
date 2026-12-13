// ツールパネルの開閉のアイコン（置いた辺の向き。右上のボタン ToolPanelButton と ⌘K の「ツールパネルの開閉」の行が同じ形を使う）
import { PanelBottom, PanelBottomDashed, PanelLeft, PanelLeftDashed, PanelRightClose, PanelRightOpen, PanelTopClose, PanelTopOpen, type LucideIcon } from "lucide-react";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/projects/ui/storage";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";

/**
 * 開く・閉じるのアイコン（いま出している辺の向き）。左と下は、左のサイドバー・ターミナルの開閉（矢印付き）と同じ形になるので、
 * 形を変えて見分ける（閉じている間は欄が点線、開いている間は欄が塗られた形）
 */
export const TOGGLE_ICONS: Record<ToolPanelPosition, { open: LucideIcon; close: LucideIcon }> = {
  right: { open: PanelRightOpen, close: PanelRightClose },
  top: { open: PanelTopOpen, close: PanelTopClose },
  left: { open: PanelLeftDashed, close: PanelLeft },
  bottom: { open: PanelBottomDashed, close: PanelBottom },
};

/** ⌘K の「ツールパネルの開閉」の行の印（置く辺の向きの、開くアイコン） */
export function ToolPanelToggleIcon({ size }: { size?: number }) {
  const [position] = useSetting(storage.settings.toolPanelPosition);
  const Icon = TOGGLE_ICONS[position].open;
  return <Icon size={size} />;
}
