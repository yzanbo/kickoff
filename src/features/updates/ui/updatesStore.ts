// 更新の様子（メインから届いたもの。Mac のアプリの外・届く前は null）と、メインの知らせを受ける殻の hook
import { useEffect } from "react";
import { ABOUT_SECTION_NAME } from "@shared/updates/settingsNames";
import type { UpdatesSnapshot } from "@shared/updates/types";
import { useOpenRequest } from "@/foundation/ui/hooks/useOpenRequest";
import { createCell } from "@/foundation/ui/store/cell";
import { openSettings } from "@/features/settings/ui";
import { updatesNative } from "./native";
export const updatesCell = createCell<UpdatesSnapshot | null>(null);

/** メニューの「アップデートを確認…」は設定の「Kickoff について」を開く */
const openAbout = () => openSettings(ABOUT_SECTION_NAME.id);

/** メインのウィンドウの殻で呼ぶ: いまの様子を読み、変わったら入れ替える。メニューの「アップデートを確認…」で設定の「Kickoff について」を開く */
export function useUpdatesBridge() {
  useEffect(() => {
    let alive = true;
    void updatesNative.snapshot().then((s) => alive && s && updatesCell.set(s));
    const offState = updatesNative.onState((s) => updatesCell.set(s));
    return () => {
      alive = false;
      offState?.();
    };
  }, []);
  useOpenRequest(updatesNative.takeOpenRequest, updatesNative.onOpenRequested, openAbout);
}
