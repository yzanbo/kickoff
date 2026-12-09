// tasks がプロジェクトの設定（設定の節 scope: "project"）に出す節: タスクの頼み方（圧縮前・圧縮後指示の次。共通の ⚙ にも出す）
import { ClipboardList } from "lucide-react";
import type { SettingsSectionDef } from "@/features/settings/ui";
import { TaskPromptSettings } from "./settings/TaskPromptSettings";

export const projectTaskPromptSection: SettingsSectionDef = { id: "tasks", scope: "project", label: "タスクの頼み方", icon: ClipboardList, order: 65, common: true, Component: TaskPromptSettings };
