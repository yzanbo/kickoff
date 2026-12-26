// まとめて消し終えたことを知らせる（設定を閉じても消し続けるので、アプリの根で受ける）
import { openSettings } from "@/features/settings/ui";
import { useServerEvent } from "@/foundation/ui/api/events";
import { showToast } from "@/foundation/ui/kit/toast";
import type { AppHost } from "@/foundation/ui/shell/points";
import { STORAGE_SECTION_NAME } from "@shared/storage/settingsNames";

export const storageRemovedHost: AppHost = {
  id: "storage.removed",
  windows: "main",
  useEffect() {
    useServerEvent("storage_removed", ({ text, clean }) => {
      // 残ったものと理由は、閉じるまでストレージの画面に残る
      showToast(text, clean ? undefined : { label: "残ったものを見る", run: () => openSettings(STORAGE_SECTION_NAME.id) });
    });
  },
};
