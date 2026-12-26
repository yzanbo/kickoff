// まとめて消し終えたことを知らせる（設定を閉じても消し続けるので、アプリの根で受ける）。
// 残ったものの知らせは、見えているウィンドウで 1 回だけにする: コアが覚え、出すときに受け取る（⌘Q で隠している間に受け取ると、だれも見ないまま終わる）
import { useEffect } from "react";
import { openSettings } from "@/features/settings/ui";
import { useServerEvent } from "@/foundation/ui/api/events";
import { showToast } from "@/foundation/ui/kit/toast";
import type { AppHost } from "@/foundation/ui/shell/points";
import { STORAGE_SECTION_NAME } from "@shared/storage/settingsNames";
import { storageApi } from "./api";

const openLeft = () => ({ label: "残ったものを見る", run: () => openSettings(STORAGE_SECTION_NAME.id) });

const announce = () =>
  void storageApi("POST /api/storage/notice/announce").then(
    ({ text }) => text !== null && showToast(text, openLeft()),
    () => {},
  );

/** 見えていればすぐ、隠れていれば次に見えたときに知らせる */
const announceIfVisible = () => {
  if (document.visibilityState === "visible") announce();
};

export const storageRemovedHost: AppHost = {
  id: "storage.removed",
  windows: "main",
  useEffect() {
    useServerEvent("storage_removed", ({ text, clean }) => {
      // 残ったものと理由は、閉じるまでストレージの画面に残る
      if (clean) showToast(text);
      else announceIfVisible();
    });
    // 前の起動で消し切れなかったものと、隠れている間に消し終えたもの
    useEffect(() => {
      announceIfVisible();
      document.addEventListener("visibilitychange", announceIfVisible);
      return () => document.removeEventListener("visibilitychange", announceIfVisible);
    }, []);
  },
};
