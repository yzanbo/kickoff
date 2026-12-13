// ⌘K の最近開いたもの（AI の open_diff で開いた差分）から、ツールパネルの「変更」の画面に頼むそのファイルの変更（頼みの種類はここで足す）
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import type { FileChange, FilesGitStatus } from "./filesGit";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「変更」の画面でそのファイルの変更を選ぶ（worktree は変更のある作業場所のワークツリーで、本体なら省く） */
    change: { path: string; worktree?: string };
  }
}

/**
 * 頼まれたファイルの変更を選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき（usePendingRequest）、Git の状態を読み終えてから選ぶ（select）。
 * もう変更がない（コミットした・戻した）ファイルは選ばない（「変更」の画面を開くだけ）
 */
export function useOpenChangeRequest(path: string | undefined, git: FilesGitStatus, select: (change: FileChange) => void): void {
  usePendingRequest(path, {
    data: [git.repo, git.version],
    apply: (wanted) => {
      if (git.repo === null) return false;
      const change = git.changeOf(wanted);
      if (change) select(change);
      return true;
    },
  });
}
