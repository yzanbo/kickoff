// 子チャットがアプリの設定に出す欄: 「表示」の子チャットを開く場所・作ったとき・親チャットに渡すとき・渡したあと
import type { SettingsItemDef } from "@/features/settings/ui";
import { ChildOpenField } from "./DisplayFields";
import { ChildChatCreateField } from "./ChildChatCreateField";
import { HandoffAfterField, HandoffViaField } from "./HandBackFields";
import { CHILD_CREATE_ITEM_NAME, CHILD_OPEN_ITEM_NAME, HANDOFF_AFTER_ITEM_NAME, HANDOFF_VIA_ITEM_NAME } from "@shared/childChats/settingsNames";

export const childChatsDisplayItems: SettingsItemDef[] = [
  { ...CHILD_OPEN_ITEM_NAME, order: 120, Component: ChildOpenField },
  { ...CHILD_CREATE_ITEM_NAME, order: 130, Component: ChildChatCreateField },
  { ...HANDOFF_VIA_ITEM_NAME, order: 140, Component: HandoffViaField },
  { ...HANDOFF_AFTER_ITEM_NAME, order: 150, Component: HandoffAfterField },
];
