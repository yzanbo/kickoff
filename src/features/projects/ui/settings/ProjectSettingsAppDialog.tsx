import { useEffect } from "react";
import type { AppDialogProps } from "@/foundation/ui/shell/points";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { ProjectEditDialog } from "./ProjectEditDialog";
import type { ProjectSettingsRequest } from "./openProjectSettings";

/** アプリのダイアログのプロジェクトの設定（openProjectSettings の頼み。頼むたびに、頼まれた節と項目で開き直す） */
export function ProjectSettingsAppDialog({ detail, onClose }: AppDialogProps) {
  const { projectId, section, focus, request } = detail as ProjectSettingsRequest;
  const { projectsById, missing } = useProjects();
  const project = projectsById.get(projectId);
  // 一覧を読んだのにないプロジェクト（開くまでの間に消した）は開かずに閉じる（閉じないと、次の頼みまで開いたままの扱いが残る）
  const gone = missing(projectId);
  // 残す: 渡した先が、React の外の店（開いているダイアログ）を閉じる
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  if (!project) return null;
  return <ProjectEditDialog key={request} project={project} initial={section} focus={focus} onClose={onClose} />;
}
