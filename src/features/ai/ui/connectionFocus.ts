// 設定の「接続」を、その AI のカードを見せて開く（使用状況の「接続を開く」が使う）
import type { ProviderId } from "@shared/settings/types";
import { openSettings } from "@/features/settings/ui";

/** 「接続」の AI のカードの目印（設定の SettingsMark の id） */
export const connectionCardMark = (provider: ProviderId): string => `ai.connection.${provider}`;

/** 設定の「接続」を開き、その AI のカードまでスクロールして少しの間だけ光らせる（設定を開いていれば「接続」に切り替える。カードは AI の一覧が届いてから描く） */
export function openConnectionFor(provider: ProviderId): void {
  openSettings("connection", { focus: connectionCardMark(provider) });
}
