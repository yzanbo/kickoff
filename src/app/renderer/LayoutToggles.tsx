import "./LayoutToggles.css";
import { PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { useCommandKeys, withKey } from "@/foundation/ui/commands";
import { ToolPanelButton } from "@/features/projects/ui/toolPanel/ToolPanelButton";
import type { ToolPanelPosition } from "@/features/projects/ui/toolPanelPositions";

interface Toggle {
  open: boolean;
  onToggle: () => void;
}

/**
 * 画面の右上の、レイアウトの開閉（VS Code の右上と同じ）: 左のサイドバー（⌘B）・下のパネル（ターミナル。⌃` / ⌘J）・
 * ツールパネル（ブラウザと、ツールバーで切り替えるプロジェクトの画面。⌥⌘B。全プロジェクトの画面では、サイドバーで選んでいるプロジェクトのもの。プロジェクトが 1 つもなければ出さない）。出せないものは渡さない。
 * アイコンは、サイドバー・フッター・右の欄の閉じる / 開くボタンと同じ向きのもの（開いていれば閉じる向き、閉じていれば開く向き）。
 * ツールパネルは ▾ で別ウィンドウ・押したときの既定の動きも選べるボタン（ToolPanelButton）。
 */
export function LayoutToggles({ sidebar, bottom, toolPanel }: { sidebar: Toggle; bottom?: Toggle; toolPanel?: Toggle & { inWindow: boolean; shown: ToolPanelPosition } }) {
  const keys = { sidebar: useCommandKeys("sidebar.toggle"), bottom: useCommandKeys("terminal.toggleBottom", { all: true }), toolPanel: useCommandKeys("projects.toggleToolPanel") };
  return (
    <div className="layout-toggles" role="group" aria-label="レイアウト">
      <IconButton
        icon={sidebar.open ? PanelLeftClose : PanelLeftOpen}
        iconSize={15}
        label={sidebar.open ? "サイドバーを閉じる" : "サイドバーを開く"}
        title={withKey(sidebar.open ? "サイドバーを閉じる" : "サイドバーを開く", keys.sidebar)}
        aria-pressed={sidebar.open}
        active={sidebar.open}
        onClick={sidebar.onToggle}
      />
      {bottom && (
        <IconButton
          icon={bottom.open ? PanelBottomClose : PanelBottomOpen}
          iconSize={15}
          label={bottom.open ? "ターミナルを閉じる" : "ターミナルを開く"}
          title={withKey(bottom.open ? "ターミナルを閉じる" : "ターミナルを開く", keys.bottom)}
          aria-pressed={bottom.open}
          active={bottom.open}
          onClick={bottom.onToggle}
        />
      )}
      {toolPanel && <ToolPanelButton open={toolPanel.open} inWindow={toolPanel.inWindow} shown={toolPanel.shown} keys={keys.toolPanel} onToggle={toolPanel.onToggle} />}
    </div>
  );
}
