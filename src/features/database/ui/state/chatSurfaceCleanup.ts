// 右の欄の DB がチャットごとに残していた保存（chat-<チャット> の tabs・treeOpen・sqlDraft）を、起動のたびに片付ける。
// ツールパネル（side-）・DB だけの別ウィンドウ（window-）・全 DB（all-）は残す
import { useEffect } from "react";
import { clearStoredIds } from "@/foundation/ui/storage";
import type { AppHost } from "@/foundation/ui/shell/points";
import { storage } from "@/features/database/ui/storage";

const isChatSurfaceKey = (id: string): boolean => id.startsWith("chat-");

/** chat-<チャット> で始まる置き場の保存をすべて消す（何度呼んでも同じ結果） */
export function cleanupChatDbStorage(): void {
  clearStoredIds(storage.settings.tabs, isChatSurfaceKey);
  clearStoredIds(storage.settings.treeOpen, isChatSurfaceKey);
  clearStoredIds(storage.settings.sqlDraft, isChatSurfaceKey);
}

/** 起動時にメインのウィンドウで 1 回だけ片付ける（保存は全ウィンドウで共有なのでメインだけで足りる） */
export const chatDbCleanupHost: AppHost = {
  id: "database.chatSurfaceCleanup",
  windows: "main",
  useEffect() {
    useEffect(() => {
      cleanupChatDbStorage();
    }, []);
  },
};
