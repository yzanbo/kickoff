// ワークツリーの行の PR の出し方（純粋な関数）: GitHub に聞けるか・［PR を作る］を出せない理由・いまのブランチの答えか
import { NO_PUBLISH_REMOTE, pushBlockedBy } from "@shared/git/pushTarget";
import type { GitStatus, PullRequestInfo } from "@shared/git/types";

type Status = Pick<Extract<GitStatus, { repo: true }>, "branch" | "upstream" | "publish_remote" | "head_remote">;

export interface PrAvailability {
  /** 出した PR を GitHub に聞ける（プッシュ先が消えて新しくは作れないブランチも、前に出した PR は見せる） */
  readable: boolean;
  /** 新しく作れない理由（title は乗せたときの詳しい説明。作れるなら null） */
  blocked: { text: string; title: string | null } | null;
}

export function prAvailabilityOf(status: Status): PrAvailability {
  if (status.branch === null) return { readable: false, blocked: { text: "ブランチから外れているので、PR は作れません", title: null } };
  const readable = status.head_remote !== null;
  // 名前の違う追いかけ先へはプッシュできるので「プッシュ先がない」とは言わない。PR に要るのは、同じ名前のブランチの置き場所
  if (!readable && status.upstream !== null) {
    return { readable, blocked: { text: "同じ名前のブランチのプッシュ先を決められないので、PR は作れません", title: `いまのプッシュ先は、名前の違う「${status.upstream}」です。PR は同じ名前のブランチから作ります。${NO_PUBLISH_REMOTE}` } };
  }
  const reason = readable ? pushBlockedBy(status) : NO_PUBLISH_REMOTE;
  return { readable, blocked: reason === null ? null : { text: "プッシュ先のリモートがないので、PR は作れません", title: reason } };
}

/** GitHub の答えと、聞いたときのブランチ */
export interface PrAnswer {
  branch: string | null;
  pr: PullRequestInfo | null;
}

/** いまのブランチの PR（null = まだない・undefined = 聞いている途中）。ワークツリーの中でブランチを切り替えたあと、新しい答えが届くまで前のブランチの PR を出さない（マージ済みなら［片付ける］が出て、切り替えた先のブランチを消してしまう） */
export const prOfBranch = (answer: PrAnswer | undefined, branch: string | null): PullRequestInfo | null | undefined => (answer?.branch === branch ? answer.pr : undefined);
