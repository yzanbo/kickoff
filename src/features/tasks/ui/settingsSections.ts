// tasks がプロジェクトの設定（設定の節 scope: "project"）に出す節: タスクの頼み方（圧縮前・圧縮後指示の次。共通の ⚙ にも出す）と、節が自分で描く項目
import { ClipboardList } from "lucide-react";
import { drawnSettingsItems, type SettingsSectionDef } from "@/features/settings/ui";
import { TaskPromptSettings } from "./settings/TaskPromptSettings";
import { TASK_PROMPT_ITEM_NAMES, TASK_PROMPT_SECTION_NAME } from "@shared/tasks/settingsNames";
import { TASK_PROMPT_KINDS } from "@shared/tasks/prompts";

export const projectTaskPromptSection: SettingsSectionDef = { ...TASK_PROMPT_SECTION_NAME, icon: ClipboardList, order: 65, common: true, Component: TaskPromptSettings };
export const projectTaskPromptItems = drawnSettingsItems(TASK_PROMPT_KINDS.map((kind) => ({ ...TASK_PROMPT_ITEM_NAMES[kind], common: true })));
