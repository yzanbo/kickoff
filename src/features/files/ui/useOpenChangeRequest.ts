// ⌘K の最近開いたもの（AI の open_diff で開いた差分）から、ツールパネルの「変更」の画面に頼むそのファイルの変更（頼みの種類はここで足す）
import { useEffect, useEffectEvent, useState } from "react";
import type { FileChange, FilesGitStatus } from "./filesGit";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「変更」の画面でそのファイルの変更を選ぶ（worktree は変更のある作業場所のワークツリーで、本体なら省く） */
    change: { path: string; worktree?: string };
  }
}

/**
 * 頼まれたファイルの変更を選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき、Git の状態を読み終えてから選ぶ（select）。
 * もう変更がない（コミットした・戻した）ファイルは選ばない（「変更」の画面を開くだけ）
 */
export function useOpenChangeRequest(path: string | undefined, git: FilesGitStatus, select: (change: FileChange) => void): void {
  const [pending, setPending] = useState<string | null>(null);
  const receive = useEffectEvent((next: string) => setPending(next));
  useEffect(() => {
    if (path) receive(path);
  }, [path]);
  const apply = useEffectEvent((wanted: string) => {
    if (git.repo === null) return;
    setPending(null);
    const change = git.changeOf(wanted);
    if (change) select(change);
  });
  useEffect(() => {
    if (pending !== null) apply(pending);
  }, [pending, git.repo, git.version]);
}
