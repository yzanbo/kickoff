import { useState } from "react";
import { usePendingRequest } from "@/foundation/ui/hooks/usePendingRequest";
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
 * ⌘K で頼まれたブランチを選ぶ。頼みはツールパネルがすぐ片付けるので、受け取ったら覚えておき（usePendingRequest）、左の一覧（ブランチ・ワークツリー）を読み終えてから、
 * その行を選んだ見た目にして（onPicked）、そのコミットを選ぶ頼みを返す（useOpenCommitRequest が表を読み終えてから選ぶ）。もうないブランチは何もしない
 */
export function useOpenBranchRequest(request: OpenBranchRequest | undefined, log: GitLogController, onPicked: (key: string) => void): OpenCommitRequest | undefined {
  const [resolved, setResolved] = useState<OpenCommitRequest | undefined>(undefined);
  usePendingRequest(request, {
    data: [log.refs, log.worktrees],
    apply: ({ name }) => {
      if (!log.refs || !log.worktrees) return false;
      const picked = branchPick(name, log.refs.branches, log.worktrees);
      if (picked) {
        onPicked(picked.key);
        setResolved({ hash: picked.hash, path: null });
      }
      return true;
    },
  });
  return resolved;
}
