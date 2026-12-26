// 更新の様子（メインから届いたもの。Mac のアプリの外・届く前は null）と、メインの知らせを受ける見張り
import { ABOUT_SECTION_NAME } from "@shared/updates/settingsNames";
import type { UpdatesSnapshot } from "@shared/updates/types";
import { startOpenRequest } from "@/foundation/ui/navigation/openRequest";
import { createCell } from "@/foundation/ui/store/cell";
import { openSettings } from "@/features/settings/ui";
import { updatesNative } from "./native";
export const updatesCell = createCell<UpdatesSnapshot | null>(null);

/** メニューの「アップデートを確認…」は設定の「Kickoff について」を開く */
const openAbout = () => openSettings(ABOUT_SECTION_NAME.id);

/** メインのウィンドウだけ: いまの様子を読み、変わったら入れ替える。メニューの「アップデートを確認…」で設定の「Kickoff について」を開く */
export function startUpdatesBridge() {
  let alive = true;
  void updatesNative.snapshot().then((s) => alive && s && updatesCell.set(s));
  const offState = updatesNative.onState((s) => updatesCell.set(s));
  const offOpen = startOpenRequest(updatesNative.takeOpenRequest, updatesNative.onOpenRequested, openAbout);
  return () => {
    alive = false;
    offState?.();
    offOpen();
  };
}
