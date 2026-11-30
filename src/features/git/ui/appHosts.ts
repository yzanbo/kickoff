// git がアプリの根に置く物: コミットのメッセージの書きかけの片付け（消したプロジェクト・消したワークツリー）
import type { AppHost } from "@/foundation/ui/shell/points";
import { onMainServerEvent, projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { clearStoredIds, storedIds } from "@/foundation/ui/storage";
import { worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { storage } from "./storage";
import { hasWorktreeKeys, isStaleCommitKey } from "./commitDraftKeys";

/**
 * ワークツリーが変わった知らせ（作った・消した・ブランチを替えた）で、もうないワークツリーのコミットのメッセージの書きかけを消す。
 * そのプロジェクトのワークツリーの書きかけがなければ一覧を聞かない。一覧を読めなければ消さない（ないと言い切れないため）
 */
function forgetGoneWorktrees(projectId: number) {
  if (!hasWorktreeKeys(storedIds(storage.settings.commitMessage), projectId)) return;
  void worktreeSource()
    .list(projectId)
    .then((list) => {
      const paths = new Set(list.map((w) => w.path));
      clearStoredIds(storage.settings.commitMessage, (key) => isStaleCommitKey(key, projectId, paths));
    })
    .catch(() => undefined);
}

export const gitHosts: AppHost[] = [
  projectDraftCleanup("git.draftCleanup", [storage.settings.commitMessage]),
  onMainServerEvent("git.worktreeDraftCleanup", "worktrees_changed", (e) => forgetGoneWorktrees(e.project_id)),
];
