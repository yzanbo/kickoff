// sidebar がアプリの設定に出す節: サイドバー（と、節が自分で描く項目）。「表示」の欄: サイドバーの上の行（新しいチャット・「全」の行）
import { PanelLeft } from "lucide-react";
import { drawnSettingsItems, type SettingsItemDef, type SettingsSectionDef } from "@/features/settings/ui";
import { NavRowsField } from "@/features/sidebar/ui/NavRowsField";
import { SidebarViewSettings } from "@/features/sidebar/ui/SidebarViewSettings";
import { NAV_ROWS_ITEM_NAME, SIDEBAR_SECTION_NAME, SIDEBAR_VIEWS_ITEM_NAME } from "@shared/sidebar/settingsNames";

export const sidebarSection: SettingsSectionDef = { ...SIDEBAR_SECTION_NAME, icon: PanelLeft, order: 30, Component: SidebarViewSettings };
export const sidebarItems = drawnSettingsItems([SIDEBAR_VIEWS_ITEM_NAME]);

// サイドバーのビュー（⚙ のポップオーバーの見え方の組）には入れない（ビューを替えるたびに上の行が出たり消えたりして分かりにくい）ので、節「サイドバー」でなく「表示」に置く
export const navRowsItem: SettingsItemDef = { ...NAV_ROWS_ITEM_NAME, order: 180, Component: NavRowsField };
