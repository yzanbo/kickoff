// chatList がアプリの設定に出す欄: 「表示」の状態ごとのチャットのまとめ方（プロジェクトの見出しのすぐ後ろ）
import type { SettingsItemDef } from "@/features/settings/ui";
import { StateChatsGroupingField } from "./StateChatsGroupingControls";

export const stateChatsGroupingItem: SettingsItemDef = { id: "chatList.stateChatsGrouping", section: "display", order: 175, Component: StateChatsGroupingField };
