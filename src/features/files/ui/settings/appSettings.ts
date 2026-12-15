// files がアプリの設定に出す欄: 「表示」のファイルを開く場所
import { FILE_OPEN_ITEM_NAME } from "@shared/files/settingsNames";
import type { SettingsItemDef } from "@/features/settings/ui";
import { FileOpenField } from "./DisplayFields";

export const fileOpenItem: SettingsItemDef = { ...FILE_OPEN_ITEM_NAME, order: 170, Component: FileOpenField };
