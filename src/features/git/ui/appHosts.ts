// git がアプリの根に置く物: コミットのメッセージの書きかけの片付け（消したプロジェクト・消したワークツリー）
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { onServerEvent } from "@/foundation/ui/api/events";
import { clearStoredIds, storedIds } from "@/foundation/ui/storage";
import { worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { storage } from "./storage";
import { hasWorktreeKeys, isStaleCommitKey } from "./commitDraftKeys";

/**
 * ワークツリーが変わった知らせ（作った・消した・ブランチを替えた）で、もうないワークツリーのコミットのメッセージの書きかけを消す。
 * そのプロジェクトのワークツリーの書きかけがなければ一覧を聞かない。一覧を読めなければ消さない（ないと言い切れないため）。
 * 保存は全ウィンドウで共有なので、メインのウィンドウだけで受ける
 */
function useWorktreeDraftCleanup() {
  useEffect(
    () =>
      onServerEvent("worktrees_changed", (e) => {
        if (!hasWorktreeKeys(storedIds(storage.settings.commitMessage), e.project_id)) return;
        void worktreeSource()
          .list(e.project_id)
          .then((list) => {
            const paths = new Set(list.map((w) => w.path));
            clearStoredIds(storage.settings.commitMessage, (key) => isStaleCommitKey(key, e.project_id, paths));
          })
          .catch(() => undefined);
      }),
    [],
  );
}

export const gitHosts: AppHost[] = [
  projectDraftCleanup("git.draftCleanup", [storage.settings.commitMessage]),
  { id: "git.worktreeDraftCleanup", windows: "main", useEffect: useWorktreeDraftCleanup },
];
