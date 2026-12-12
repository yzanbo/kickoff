// projects がプロジェクトの設定（設定の節 scope: "project"）に出す節: 基本情報・参照資料・削除（と、節が自分で描く項目）
import { FileText, Library, Trash2 } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { BasicInfo } from "./BasicInfo";
import { DeleteProject } from "./DeleteProject";
import { ReferencesSection } from "./ReferenceEditor";
import {
  ADD_REFERENCE_ITEM_NAME,
  BASIC_SECTION_NAME,
  DELETE_PROJECT_ITEM_NAME,
  DELETE_SECTION_NAME,
  PROJECT_COLOR_ITEM_NAME,
  PROJECT_DESCRIPTION_ITEM_NAME,
  PROJECT_FOLDER_ITEM_NAME,
  PROJECT_ICON_ITEM_NAME,
  PROJECT_NAME_ITEM_NAME,
  PROJECT_TAGS_ITEM_NAME,
  REFERENCES_SECTION_NAME,
} from "@shared/projects/settingsNames";

export const basicSection: SettingsSectionDef = { ...BASIC_SECTION_NAME, icon: FileText, order: 10, common: true, Component: BasicInfo };
export const referencesSection: SettingsSectionDef = { ...REFERENCES_SECTION_NAME, icon: Library, order: 20, common: true, Component: ReferencesSection };
export const deleteSection: SettingsSectionDef = { ...DELETE_SECTION_NAME, icon: Trash2, order: 90, danger: true, Component: DeleteProject };

/** 3 つの節が自分で描く項目（共通の設定は概要だけの基本情報と参照資料を出すので、その 2 つに common を付ける） */
export const projectSettingsItems = drawnSettingsItems([
  PROJECT_NAME_ITEM_NAME,
  { ...PROJECT_DESCRIPTION_ITEM_NAME, common: true },
  PROJECT_FOLDER_ITEM_NAME,
  PROJECT_ICON_ITEM_NAME,
  PROJECT_COLOR_ITEM_NAME,
  PROJECT_TAGS_ITEM_NAME,
  { ...ADD_REFERENCE_ITEM_NAME, common: true },
  DELETE_PROJECT_ITEM_NAME,
]);
