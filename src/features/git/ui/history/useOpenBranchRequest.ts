import { useEffect, useEffectEvent, useState } from "react";
import type { GitLogController } from "./useGitLog";
import type { OpenCommitRequest } from "./openCommitModel";
import { branchPick } from "./refGroups";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「履歴」でそのブランチを選んだ状態にする（⌘K。checkout しない。worktree は探した作業場所のワークツリーで、本体なら省く） */
    branch: { name: string; worktree?: string };
  }
}

/** ⌘K から履歴へ頼まれたブランチ（頼みごとに別の値。同じブランチを続けて頼んでも受け直す） */
export interface OpenBranchRequest {
  name: string;
}

/**
 * ⌘K で頼まれたブランチを選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき、左の一覧（ブランチ・ワークツリー）を読み終えてから、
 * その行を選んだ見た目にして（onPicked）、そのコミットを選ぶ頼みを返す（useOpenCommitRequest が表を読み終えてから選ぶ）。もうないブランチは何もしない
 */
export function useOpenBranchRequest(request: OpenBranchRequest | undefined, log: GitLogController, onPicked: (key: string) => void): OpenCommitRequest | undefined {
  const [pending, setPending] = useState<string | null>(null);
  const [resolved, setResolved] = useState<OpenCommitRequest | undefined>(undefined);
  const receive = useEffectEvent((name: string) => setPending(name));
  useEffect(() => {
    if (request) receive(request.name);
  }, [request]);
  const apply = useEffectEvent((name: string) => {
    if (!log.refs || !log.worktrees) return;
    setPending(null);
    const picked = branchPick(name, log.refs.branches, log.worktrees);
    if (!picked) return;
    onPicked(picked.key);
    setResolved({ hash: picked.hash, path: null });
  });
  useEffect(() => {
    if (pending) apply(pending);
  }, [pending, log.refs, log.worktrees]);
  return resolved;
}
