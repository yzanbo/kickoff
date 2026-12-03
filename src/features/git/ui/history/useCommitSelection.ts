import { useState } from "react";
import type { GitCommit } from "@shared/git/types";
import type { GitLogController } from "./useGitLog";
import { clickSelection, inTableOrder, isMultiTarget, singleSelection, type ClickKeys, type CommitSelection } from "./commitSelectionModel";

/**
 * 履歴の表で選んでいるコミット（⌘クリックで足す・外す、Shift クリックで間をまとめて足す。ふつうのクリック・左の一覧・親を押したときは 1 つだけ）。
 * commit は下の詳細に出す主のコミット（最後にクリックした行）。別のプロジェクトに切り替えたら外す（ほかのリポジトリにはない）
 */
export function useCommitSelection(projectId: number, log: GitLogController) {
  const [picked, setPicked] = useState<{ projectId: number; commit: GitCommit; selection: CommitSelection }>();
  const current = picked?.projectId === projectId ? picked : undefined;
  const selection = current?.selection ?? null;
  const commits = log.commits ?? [];

  const selectOne = (commit: GitCommit) => setPicked({ projectId, commit, selection: singleSelection(commit.hash) });

  return {
    commit: current?.commit,
    /** 選んでいるコミット（表の行の見た目に使う） */
    selected: new Set(selection?.hashes ?? []),
    selectOne,
    /** 表の行のクリック（押していたキーで足す・外す・間をまとめる。何も選ばなくなったら詳細を閉じる） */
    click: (commit: GitCommit, keys: ClickKeys) => {
      const next = clickSelection(selection, commit.hash, commits.map((c) => c.hash), keys);
      const primary = next && (next.primary === commit.hash ? commit : commits.find((c) => c.hash === next.primary));
      setPicked(next && primary ? { projectId, commit: primary, selection: next } : undefined);
    },
    /**
     * 行を右クリックしたときのメニューの相手。いくつか選んだうちの行なら選んだすべて（表の並び = 新しい順）、
     * 違えば選びをその 1 行にして null（1 つのメニュー）
     */
    menuTargets: (commit: GitCommit): GitCommit[] | null => {
      // 取り直した履歴から消えたコミット（リセットしたなど）は外す
      const many = isMultiTarget(selection, commit.hash) ? inTableOrder(selection?.hashes ?? [], commits) : [];
      if (many.length > 1) return many;
      selectOne(commit);
      return null;
    },
  };
}
