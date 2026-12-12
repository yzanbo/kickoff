// snippets がアプリの設定に出す節と欄: 定型文（と、節が自分で描く項目）・「表示」の定型文の列
import { MessageSquareQuote } from "lucide-react";
import { drawnSettingsItems, type SettingsItemDef, type SettingsSectionDef } from "@/features/settings/ui";
import { SnippetSettings } from "./SnippetSettings";
import { SnippetRowField } from "./SnippetRowField";
import { SNIPPET_LIST_ITEM_NAMES, SNIPPET_ROW_ITEM_NAME, SNIPPETS_SECTION_NAME } from "@shared/snippets/settingsNames";

export const snippetsAppSection: SettingsSectionDef = { ...SNIPPETS_SECTION_NAME, icon: MessageSquareQuote, order: 70, Component: SnippetSettings };
export const snippetRowItem: SettingsItemDef = { ...SNIPPET_ROW_ITEM_NAME, order: 100, Component: SnippetRowField };
export const snippetsAppItems = drawnSettingsItems([SNIPPET_LIST_ITEM_NAMES.app]);
