import type { ReactNode } from "react";
import { WorkplaceProvider } from "@/foundation/ui/workplace/workplaceContext";
import { useProjects } from "@/features/projects/ui";
import { useFilesGitStatus } from "./filesGit";
import { FileTabsContext, type FileTabsEnv } from "./ProjectFileTab";

/** 差分のタブの「編集」は、変更の一覧のある画面だけ（自分の作業場所を持つタブは中身だけを開く） */
const NO_OPEN = () => {};

/**
 * 自分の作業場所を持つファイルのタブの枠: 中身が読む作業場所と Git の状態を、そのタブの作業場所のものにする
 * （外側の画面の作業場所のままだと、ワークツリーのファイルのつもりで、本体の同じ名前のファイルを開いて保存してしまう）
 */
export function ProjectFileFrame({ projectId, worktree, visible, children }: { projectId: number; worktree: string | null; visible: boolean; children: ReactNode }) {
  const { projectsById } = useProjects();
  const place = { projectId, worktree };
  const git = useFilesGitStatus(place, visible);
  const repoPath = projectsById.get(projectId)?.repo_path;
  if (repoPath === undefined) return <p className="muted small diff-message">読み込み中…</p>;
  const env: FileTabsEnv = { projectId, repoPath, git, open: NO_OPEN };
  return (
    <WorkplaceProvider value={place}>
      <FileTabsContext.Provider value={env}>{children}</FileTabsContext.Provider>
    </WorkplaceProvider>
  );
}
