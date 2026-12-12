// projects がアプリの根に置く物: 新しいプロジェクトのダイアログと、プロジェクトがないのに新しいチャットを始めようとしたときの案内・
// 外から節と項目を指して開くプロジェクトの設定（⌘K の「設定」の行）・消したプロジェクトの書きかけの片付け
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";
import { NewProjectAppDialog } from "./new/NewProjectAppDialog";
import { NoProjectsGuide } from "./NoProjectsGuide";
import { ProjectSettingsAppDialog } from "./settings/ProjectSettingsAppDialog";

export const projectsHosts: AppHost[] = [
  projectDraftCleanup("projects.draftCleanup", [storage.settings.descriptionDraft]),
  { id: "newProject", windows: "main", order: 70, dialog: { id: "newProject", Dialog: NewProjectAppDialog } },
  { id: "noProjectsGuide", windows: "main", order: 80, dialog: { id: "noProjectsGuide", Dialog: NoProjectsGuide } },
  { id: "projectSettings", windows: "main", order: 85, dialog: { id: "projectSettings", Dialog: ProjectSettingsAppDialog } },
];
