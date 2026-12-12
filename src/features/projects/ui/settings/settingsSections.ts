// projects がプロジェクトの設定（設定の節 scope: "project"）に出す節: 基本情報・参照資料・削除
import { FileText, Library, Trash2 } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { BasicInfo } from "./BasicInfo";
import { DeleteProject } from "./DeleteProject";
import { ReferencesSection } from "./ReferenceEditor";
import { BASIC_SECTION_NAME, DELETE_SECTION_NAME, REFERENCES_SECTION_NAME } from "@shared/projects/settingsNames";

export const basicSection: SettingsSectionDef = { ...BASIC_SECTION_NAME, icon: FileText, order: 10, common: true, Component: BasicInfo };
export const referencesSection: SettingsSectionDef = { ...REFERENCES_SECTION_NAME, icon: Library, order: 20, common: true, Component: ReferencesSection };
export const deleteSection: SettingsSectionDef = { ...DELETE_SECTION_NAME, icon: Trash2, order: 90, danger: true, Component: DeleteProject };
