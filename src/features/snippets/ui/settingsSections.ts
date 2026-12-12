// snippets がプロジェクトの設定（設定の節 scope: "project"）に出す節: 定型文（そのプロジェクトで使うもの）と、節が自分で描く項目
import { MessageSquareQuote } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { SnippetSettings } from "./SnippetSettings";
import { PROJECT_SNIPPETS_SECTION_NAME, SNIPPET_LIST_ITEM_NAMES } from "@shared/snippets/settingsNames";

export const projectSnippetsSection: SettingsSectionDef = { ...PROJECT_SNIPPETS_SECTION_NAME, icon: MessageSquareQuote, order: 50, common: true, Component: SnippetSettings };
export const projectSnippetsItems = drawnSettingsItems([{ ...SNIPPET_LIST_ITEM_NAMES.project, common: true }]);
