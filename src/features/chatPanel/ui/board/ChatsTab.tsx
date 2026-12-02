import "./ChatsTab.css";
import type { ReopenRoute } from "@/foundation/ui/navigation/router";
import { useProjectChatsPanel } from "./useProjectChatsPanel";
import { Panel } from "@/features/panel/ui";

/**
 * プロジェクトの「チャット」タブ: チャットのパネル（タブ・分割・右の欄）を横幅いっぱいに出す。
 * ボードのカード・サイドバー・検索から開いたチャット・新しいチャット（focus）はここで開く。パネルは画面そのものなので、
 * 欄の決まり（chatSurfaces.ts の kanban）でいつも開いておき、閉じる・幅を変えるなどの道具を持たない（タブがなければ案内を出す）
 */
export function ChatsTab({ projectId, focus }: { projectId: number; focus?: ReopenRoute }) {
  const panel = useProjectChatsPanel({ projectId, focus });
  return (
    <div className="chats-tab">
      <Panel panel={panel} />
    </div>
  );
}
