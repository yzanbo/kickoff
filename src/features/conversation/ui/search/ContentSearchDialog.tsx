import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { useWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { useExistingProject } from "@/features/projects/ui";
import { SearchPanel } from "./SearchPanel";

/** アプリのダイアログの全文検索（範囲の初めは、いまのチャット・いまのプロジェクト。別ウィンドウでは、その中身のチャット・プロジェクト） */
export function ContentSearchDialog({ onClose }: { onClose(): void }) {
  const route = useRoute();
  const place = useWindowPlace();
  const projectId = useExistingProject(place ? place.projectId : routeProjectId(route));
  const chatId = place ? place.chatId : route.name === "chat" ? route.chatId : undefined;
  return <SearchPanel chatId={chatId} projectId={projectId} onClose={onClose} />;
}
