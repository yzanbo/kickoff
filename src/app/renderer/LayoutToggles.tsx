import "./LayoutToggles.css";
import { PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { cx } from "@/foundation/ui/lib/cx";
import { useCommandKeys } from "@/foundation/ui/commands";
import type { ProjectHeaderMode } from "@/features/projects/ui/page/headerMode";
import { RightSidebarButton } from "@/features/projects/ui/rightSidebar/RightSidebarButton";

interface Toggle {
  open: boolean;
  onToggle: () => void;
}

/**
 * 画面の右上の、レイアウトの開閉（VS Code の右上と同じ）: 左のサイドバー（⌘B）・下のパネル（ターミナル。⌃` / ⌘J）・
 * 右サイドバー = チャット欄（ブラウザと、右端のアイコンの列で切り替えるプロジェクトの画面。⌥⌘B。全プロジェクトの画面では、サイドバーで選んでいるプロジェクトのもの。プロジェクトが 1 つもなければ出さない）。出せないものは渡さない。
 * アイコンは、サイドバー・フッター・右の欄の閉じる / 開くボタンと同じ向きのもの（開いていれば閉じる向き、閉じていれば開く向き）。
 * 右サイドバーは ▾ で別ウィンドウ・押したときの既定の動きも選べるボタン（RightSidebarButton）。
 * プロジェクトの画面では、見出しの行の出し方（reveal）に合わせる: 寄せたときだけ表示なら見出しと一緒に出し入れし（.layout-toggles.auto-hide）、
 * 非表示なら出さない（ショートカットはそのまま効く）
 */
export function LayoutToggles({ sidebar, bottom, chat, reveal = "show" }: { sidebar: Toggle; bottom?: Toggle; chat?: Toggle & { inWindow: boolean }; reveal?: ProjectHeaderMode }) {
  const keys = { sidebar: useCommandKeys("sidebar.toggle"), bottom: useCommandKeys("terminal.toggleBottom", { all: true }), chat: useCommandKeys("projects.toggleRightSidebar") };
  if (reveal === "hide") return null;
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
      {chat && <RightSidebarButton open={chat.open} inWindow={chat.inWindow} keys={keys.chat} onToggle={chat.onToggle} />}
    </div>
  );
}
