import { Check } from "lucide-react";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useMediaQuery } from "@/foundation/ui/kit/layout/useMediaQuery";
import { MenuSub } from "@/foundation/ui/kit/MenuFlyout";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";
import { storage } from "@/features/projects/ui/storage";
import { TOOL_PANEL_POSITION_LABELS, TOOL_PANEL_POSITIONS, type ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";
import { NARROW_LAYOUT_QUERY, shownToolPanelPosition, toolPanelPositionNote } from "./toolPanelLayoutModel";

/** 置く位置の設定と、いま出す位置（狭い窓では左右を下に出す。別ウィンドウ inWindow は狭くても移さない） */
export function useToolPanelPosition({ inWindow = false }: { inWindow?: boolean } = {}) {
  const [position, setPosition] = useSetting(storage.settings.toolPanelPosition);
  const narrow = useMediaQuery(NARROW_LAYOUT_QUERY);
  return { position, shown: shownToolPanelPosition(position, narrow && !inWindow), setPosition };
}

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
