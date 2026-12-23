// ワークツリーの行の PR を読む・作る関数（拡張点 worktreePullRequests。ルートの持ち主の github が 1 つだけ登録する）
import type { PullRequestInfo } from "@shared/git/types";
import type { GitTarget } from "@/foundation/ui/api/workdir";
import { definePoint } from "@/foundation/ui/points";

export interface WorktreePullRequestSource {
  /** 作業場所のブランチの PR（なければ null） */
  get(target: GitTarget): Promise<PullRequestInfo | null>;
  /** 作業場所のブランチの PR を作る（プッシュの送り先を聞かれてやめたら null） */
  create(target: GitTarget): Promise<PullRequestInfo | null>;
}

export const worktreePullRequests = definePoint<WorktreePullRequestSource>("worktreePullRequests");

const missing = () => Promise.reject(new Error("PR の拡張点（worktreePullRequests）に登録がない"));
const NO_SOURCE: WorktreePullRequestSource = { get: missing, create: missing };

/** 登録された実装（登録がなければ、どれも失敗を返す実装） */
export const pullRequestSource = (): WorktreePullRequestSource => worktreePullRequests.items()[0] ?? NO_SOURCE;
