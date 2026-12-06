import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { togglePanel, usePanelOpen } from "@/features/panel/ui";
import { chatSidePanel } from "@/features/chat/ui";

/**
 * チャットの見出しの右端の、右の欄（そのチャットのサブエージェント・変更・ファイル・ノート・子チャットのタブ）を開く・閉じるボタン。
 * アイコンは右の欄のタブの列の右端の閉じるボタンと同じ形で、開いているときは閉じる向き（PanelRightClose）、閉じているときは開く向き（PanelRightOpen）。
 * 開いているかは向きで分かるので、色はほかの見出しのボタンと同じ（アクセントの色にしない）。タブがなくても開け、そのときは何を開けるかの案内を出す（SURFACES.agents の emptyHint）
 */
export function AgentPanelToggle({ chatId }: { chatId: number }) {
  const key = chatSidePanel(chatId);
  const open = usePanelOpen(key);
  return (
    <IconButton
      icon={open ? PanelRightClose : PanelRightOpen}
      label={open ? "右の欄を閉じる" : "右の欄を開く"}
      title={open ? "右の欄を閉じる（タブは残る）" : "右の欄を開く（サブエージェント・変更・ファイル・ノート・子チャットのタブ）"}
      // 右の欄の開閉のキー（shownChat.ts の toggleSideCommand）は、いま見ているチャットのこのボタンと同じ
      command="chatPanel.toggleSide"
      aria-pressed={open}
      className="chat-agents-toggle"
      onClick={() => togglePanel(key)}
    />
  );
}
