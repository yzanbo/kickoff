import { useRoute, type Route } from "@/foundation/ui/navigation/router";
import { chatsPanel } from "@/features/chat/ui";
import type { PlacedDraft } from "./panelDrafts";

/**
 * 下書きのタブを、いまの画面で見ているか: そのプロジェクトのチャットの画面にいて、そのパネルで表示中のタブが、この下書きである。
 * showing は欄の中で表示中かだけを言い、ほかの画面にいる間も true のままなので、画面（URL）も合わせて見る
 */
export function isDraftSelected(draft: Pick<PlacedDraft, "projectId" | "panel" | "showing">, route: Route): boolean {
  if (!draft.showing || draft.panel !== chatsPanel(draft.projectId)) return false;
  return route.name === "project" && route.id === draft.projectId && route.tab === "chats";
}

/** 下書きの行・カードを選択中に見せるか（チャットの行が URL で選択中になるのと同じく、タブで選んでいるものが一覧でも分かるように） */
export const useDraftSelected = (draft: PlacedDraft): boolean => isDraftSelected(draft, useRoute());
