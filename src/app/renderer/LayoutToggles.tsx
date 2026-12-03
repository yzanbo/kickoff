import "./LayoutToggles.css";
import { PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { cx } from "@/foundation/ui/lib/cx";
import { useCommandKeys } from "@/foundation/ui/commands";
import type { ProjectHeaderMode } from "@/features/projects/ui/page/headerMode";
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
 * プロジェクトの画面では、見出しの行の出し方（reveal）に合わせる: 寄せたときだけ表示なら見出しと一緒に出し入れする（.layout-toggles.auto-hide）
 */
export function LayoutToggles({ sidebar, bottom, toolPanel, reveal = "show" }: { sidebar: Toggle; bottom?: Toggle; toolPanel?: Toggle & { inWindow: boolean; shown: ToolPanelPosition }; reveal?: ProjectHeaderMode }) {
  const keys = { sidebar: useCommandKeys("sidebar.toggle"), bottom: useCommandKeys("terminal.toggleBottom", { all: true }), toolPanel: useCommandKeys("projects.toggleToolPanel") };
  return (
    <div className={cx("layout-toggles", reveal === "hover" && "auto-hide")} role="group" aria-label="レイアウト">
      <IconButton
        icon={sidebar.open ? PanelLeftClose : PanelLeftOpen}
        iconSize={15}
        label={sidebar.open ? "サイドバーを閉じる" : "サイドバーを開く"}
        title={`${sidebar.open ? "サイドバーを閉じる" : "サイドバーを開く"}（${keys.sidebar}）`}
        aria-pressed={sidebar.open}
        active={sidebar.open}
        onClick={sidebar.onToggle}
      />
      {bottom && (
        <IconButton
          icon={bottom.open ? PanelBottomClose : PanelBottomOpen}
          iconSize={15}
          label={bottom.open ? "ターミナルを閉じる" : "ターミナルを開く"}
          title={`${bottom.open ? "ターミナルを閉じる" : "ターミナルを開く"}（${keys.bottom}）`}
          aria-pressed={bottom.open}
          active={bottom.open}
          onClick={bottom.onToggle}
        />
      )}
      {toolPanel && <ToolPanelButton open={toolPanel.open} inWindow={toolPanel.inWindow} shown={toolPanel.shown} keys={keys.toolPanel} onToggle={toolPanel.onToggle} />}
    </div>
  );
}
