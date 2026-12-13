// git がプロジェクトの画面の表（projectViews）に出す画面の中身: ツールバーの変更の数・履歴（変更の中身は files の EditorViewPage）
import { useBusyBadge } from "@/foundation/ui/hooks/useBusyBadge";
import type { ProjectViewBadge, ProjectViewBadgeProps, ProjectViewContext } from "@/features/projects/ui";
import { HistoryTab } from "./history/HistoryTab";
import { useGitStatus } from "./useGitStatus";

/** 履歴の画面（頼まれたコミット・ブランチは、ツールパネルがその作業場所に切り替えてから渡す） */
export const HistoryViewPage = ({ project, worktree, setWorktree, request, visible }: ProjectViewContext) => (
  <HistoryTab
    key={worktree ?? ""}
    projectId={project.id}
    worktree={worktree ?? undefined}
    onWorktreeChange={(next) => setWorktree(next ?? null)}
    openCommit={request?.kind === "commit" ? request : undefined}
    openBranch={request?.kind === "branch" ? request : undefined}
    visible={visible !== false}
  />
);

/** ツールバーの変更の数（ツールパネルが見ている作業場所の変更のあるファイル。取り直している最中は数の代わりに更新中の印） */
export function useChangesBadge({ projectId, worktree }: ProjectViewBadgeProps): ProjectViewBadge {
  const git = useGitStatus({ projectId, worktree });
  const refreshing = useBusyBadge(git.refreshing);
  const label = `変更のあるファイル ${git.count} 件`;
  return {
    label: git.count > 0 ? label : null,
    refreshing,
    node: git.count > 0 && (
      <span className="change-count" aria-hidden>
        {git.count}
      </span>
    ),
  };
}
