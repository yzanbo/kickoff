// ⌘K の最近開いたもの（AI の open_diff で開いた差分）から、ツールパネルの「変更」の画面に頼むそのファイルの変更（頼みの種類はここで足す）
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
import type { FileChange, FilesGitStatus } from "./filesGit";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「変更」の画面でそのファイルの変更を選ぶ（path は作業場所の中のパス） */
    change: { path: string };
  }
}

/**
 * 頼まれたファイルの変更を選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき（usePendingRequest）、Git の状態を読み終えてから選ぶ（select）。
 * もう変更がない（コミットした・戻した）ファイルは選ばない（「変更」の画面を開くだけ）
 */
export function useOpenChangeRequest(request: { path: string } | undefined, git: FilesGitStatus, select: (change: FileChange) => void): void {
  usePendingRequest(request, {
    data: [git.repo, git.version],
    apply: ({ path }) => {
      if (git.repo === null) return false;
      const change = git.changeOf(path);
      if (change) select(change);
      return true;
    },
  });
}
