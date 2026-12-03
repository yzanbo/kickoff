import { Check } from "lucide-react";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { TOOL_PANEL_POSITION_LABELS, TOOL_PANEL_POSITIONS, type ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";
import { toolPanelPositionNote } from "./toolPanelLayoutModel";
import { useToolPanelPosition } from "./useToolPanel";

/**
 * メニューの「ツールパネルの位置 ▸ 上・下・左・右」（右上のツールパネルのボタンの ▾・ツールバーの右クリック）。
 * ✓ は選んだ位置（設定）のままにし、狭いので下に出しているときは添え書きで知らせる
 */
export function ToolPanelPositionMenu({ inWindow = false }: { inWindow?: boolean }) {
  const { position, shown, setPosition } = useToolPanelPosition({ inWindow });
  return (
    <MenuSub label="ツールパネルの位置" menuLabel="ツールパネルとツールバーを置く位置（チャットパネルに対して）">
      {TOOL_PANEL_POSITIONS.map((value: ToolPanelPosition) => {
        const note = toolPanelPositionNote(value, position, shown);
        return (
          <MenuItem key={value} role="menuitemradio" checked={position === value} title={`ツールパネルとツールバーをチャットパネルの${TOOL_PANEL_POSITION_LABELS[value]}に置く`} onSelect={() => setPosition(value)}>
            <span className="project-switch-item">
              {TOOL_PANEL_POSITION_LABELS[value]}
              {note && <span className="muted">（{note}）</span>}
            </span>
            {position === value && <Check size={14} aria-hidden />}
          </MenuItem>
        );
      })}
    </MenuSub>
  );
}
