import { useEffect, useEffectEvent } from "react";
import { isGoneWorktree } from "@/foundation/ui/workplace/workplace";
import { useWorktrees, worktreesStore } from "@/foundation/ui/workplace/worktreesStore";

/**
 * 見ている作業場所（worktree。null = 本体）を、いまあるものに直して返す。もうないワークツリー（アプリの外で消された・片付けた）なら本体（null）を返し、onGone で覚えた値も戻してもらう。
 * 中の部品が問い合わせる前に決める（中の部品はコアに断られるとエラーだけを描き、作業場所の切り替えも出せないため）。
 * 一覧を読み込む前と skip のとき（作業場所がこのプロジェクトのものと限らない間）は、渡された作業場所のまま返す
 */
export function useLiveWorktree(projectId: number, worktree: string | null, { skip, onGone }: { skip: boolean; onGone: () => void }): string | null {
  const checking = skip ? null : worktree;
  const worktrees = useWorktrees(projectId);
  useEffect(() => {
    if (checking) worktreesStore.ensure(projectId);
  }, [projectId, checking]);
  const gone = isGoneWorktree(worktrees, checking);
  const forget = useEffectEvent(onGone);
  useEffect(() => {
    if (gone) forget();
  }, [gone]);
  return gone ? null : worktree;
}
