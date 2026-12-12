// trash がアプリの設定に出す節: ゴミ箱と整理（欄はほかの機能も入れる。trash の欄はプロジェクトのないもの）
import { Trash2 } from "lucide-react";
import type { SettingsItemDef, SettingsSectionDef } from "@/features/settings/ui";
import { TrashSettings, UnassignedTrash } from "@/features/trash/ui/TrashSettings";
import { TRASH_SECTION_NAME, UNASSIGNED_TRASH_ITEM_NAME } from "@shared/trash/settingsNames";

export const trashSection: SettingsSectionDef = { ...TRASH_SECTION_NAME, icon: Trash2, order: 160, Component: TrashSettings };
export const unassignedTrashItem: SettingsItemDef = { ...UNASSIGNED_TRASH_ITEM_NAME, order: 40, Component: UnassignedTrash };
