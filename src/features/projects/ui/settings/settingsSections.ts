// projects がプロジェクトの設定（設定の節 scope: "project"）に出す節: 基本情報・参照資料・削除（と、節が自分で描く項目）
import { FileText, Library, Trash2 } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { BasicInfo } from "./BasicInfo";
import { DeleteProject } from "./DeleteProject";
import { ReferencesSection } from "./ReferenceEditor";
import { BASIC_SECTION_NAME, DELETE_SECTION_NAME, PROJECT_SETTINGS_DRAWN_ITEMS, REFERENCES_SECTION_NAME } from "@shared/projects/settingsNames";

export const basicSection: SettingsSectionDef = { ...BASIC_SECTION_NAME, icon: FileText, order: 10, Component: BasicInfo };
export const referencesSection: SettingsSectionDef = { ...REFERENCES_SECTION_NAME, icon: Library, order: 20, Component: ReferencesSection };
export const deleteSection: SettingsSectionDef = { ...DELETE_SECTION_NAME, icon: Trash2, order: 90, danger: true, Component: DeleteProject };

/** 3 つの節が自分で描く項目（共通の設定に出す概要と参照資料の追加は、名前が common を持つ） */
export const projectSettingsItems = drawnSettingsItems(PROJECT_SETTINGS_DRAWN_ITEMS);
