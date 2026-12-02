// projects がアプリの設定に出す欄: 「表示」のプロジェクトの見出し
import type { SettingsItemDef } from "@/features/settings/ui";
import { ProjectHeaderField } from "./DisplayFields";

export const projectsDisplayItems: SettingsItemDef[] = [
  { id: "projects.header", section: "display", order: 170, Component: ProjectHeaderField },
];
