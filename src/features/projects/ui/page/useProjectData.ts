import { useMemo, useState } from "react";
import type { Project } from "@shared/projects/types";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { useProjectChatsLoad, useProjectGroupsLoad } from "@/features/projects/ui/projectChats";
import { useProjectGroups } from "@/features/projects/ui/groups/store";

/** プロジェクト画面に出すもの（中のチャット・グループは、画面の中身がそれぞれの店から読む） */
export interface ProjectData {
  project: Project;
}

/**
 * プロジェクト画面のデータ（プロジェクトの店と、チャット・グループの一覧を読み終えたか。どれも知らせで直るので、取り直さない）。
 * まだ届いていないもの（初めて開くプロジェクトのグループなど）があれば、届くまで前に出していたプロジェクトの画面を返す
 * （画面の側で、data.project.id !== id の間は薄くして出す）
 */
export function useProjectData(id: number) {
  const { projectsById, error: projectsError } = useProjects();
  // プロジェクトのグループは、読めなくても画面は出せる（サイドバーに見出しが出ないだけ）ので、待たずにエラーだけを出す
  const { error: projectGroupsError } = useProjectGroups();
  const project = projectsById.get(id);
  const chats = useProjectChatsLoad(id);
  const groups = useProjectGroupsLoad(id);
  const ready = project !== undefined && chats.loaded && groups.loaded;
  // 残す: 描くたびに別の物になると、下の比べ方では描き直しが止まらない
  const current = useMemo(() => (ready ? { project } : undefined), [ready, project]);
  // 前に出していたプロジェクトの画面（切り替えた直後、まだ届いていないものがある間に薄くして出す）
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  return {
    data: current ?? last,
    error: projectsError ?? projectGroupsError ?? chats.error ?? groups.error,
  };
}
