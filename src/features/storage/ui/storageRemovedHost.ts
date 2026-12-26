// まとめて消し終えたことを知らせる（設定を閉じても消し続けるので、アプリの根で受ける）
import { useEffect } from "react";
import { openSettings } from "@/features/settings/ui";
import { useServerEvent } from "@/foundation/ui/api/events";
import { showToast } from "@/foundation/ui/kit/toast";
import type { AppHost } from "@/foundation/ui/shell/points";
import { STORAGE_SECTION_NAME } from "@shared/storage/settingsNames";
import { storageApi } from "./api";

const openLeft = () => ({ label: "残ったものを見る", run: () => openSettings(STORAGE_SECTION_NAME.id) });

export const storageRemovedHost: AppHost = {
  id: "storage.removed",
  windows: "main",
  useEffect() {
    useServerEvent("storage_removed", ({ text, clean }) => {
      // 残ったものと理由は、閉じるまでストレージの画面に残る
      showToast(text, clean ? undefined : openLeft());
    });
    // 前の起動で消し切れなかったもの。1 回だけにするのはコアが覚える（画面を読み込み直しても、もう出さない）
    useEffect(() => {
      void storageApi("POST /api/storage/notice/announce").then(
        ({ text }) => text !== null && showToast(text, openLeft()),
        () => {},
      );
    }, []);
  },
};
