// chat がゴミ箱に出すもの: 種類 chat・session の行の描き方と、設定の「ゴミ箱と整理」のアーカイブ済みのチャットの整理・使っていない会話記録・片付けられていない会話の欄
import { History, MessageSquare } from "lucide-react";
import type { SettingsItemDef } from "@/features/settings/ui";
import type { TrashKindView } from "@/features/trash/ui";
import { ArchiveCleanup } from "./ArchiveCleanup";
import { CleanupTroubles } from "./CleanupTroubles";
import { OrphanSessions } from "./OrphanSessions";
import { SessionTrashBy } from "./SessionTrashBy";
import { ARCHIVE_CLEANUP_ITEM_NAME, ORPHAN_SESSIONS_ITEM_NAME, SESSION_CLEANUP_ITEM_NAME } from "@shared/chat/settingsNames";

export const chatTrashKind: TrashKindView = { kind: "chat", icon: () => MessageSquare };
export const sessionTrashKind: TrashKindView = { kind: "session", icon: () => History, By: SessionTrashBy };

// 片付けが止まっている知らせなので、節の先頭に出す
export const cleanupTroublesItem: SettingsItemDef = { ...SESSION_CLEANUP_ITEM_NAME, order: 5, Component: CleanupTroubles };
export const archiveCleanupItem: SettingsItemDef = { ...ARCHIVE_CLEANUP_ITEM_NAME, order: 20, Component: ArchiveCleanup };
export const orphanSessionsItem: SettingsItemDef = { ...ORPHAN_SESSIONS_ITEM_NAME, order: 30, Component: OrphanSessions };
