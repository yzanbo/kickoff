// chat がゴミ箱に出すもの: 種類 chat・session の行の描き方と、設定の「ゴミ箱と整理」の使っていない会話記録の欄
import { History, MessageSquare } from "lucide-react";
import type { SettingsItemDef } from "@/features/settings/ui";
import type { TrashKindView } from "@/features/trash/ui";
import { OrphanSessions } from "./OrphanSessions";
import { SessionTrashBy } from "./SessionTrashBy";
import { ORPHAN_SESSIONS_ITEM_NAME } from "@shared/chat/settingsNames";

export const chatTrashKind: TrashKindView = { kind: "chat", icon: () => MessageSquare };
export const sessionTrashKind: TrashKindView = { kind: "session", icon: () => History, By: SessionTrashBy };

export const orphanSessionsItem: SettingsItemDef = { ...ORPHAN_SESSIONS_ITEM_NAME, order: 30, Component: OrphanSessions };
