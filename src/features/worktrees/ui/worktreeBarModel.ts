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
  // ほかの人の PR を取り出したブランチは、置き場所が決まっていない（出した PR は聞けない）が、公開するリモートへプッシュすれば作れる
  const reason = pushBlockedBy(status);
  return { readable, blocked: reason === null ? null : { text: "プッシュ先のリモートがないので、PR は作れません", title: reason } };
}

/** GitHub の答えと、聞いたときのブランチ */
export interface PrAnswer {
  branch: string | null;
  pr: PullRequestInfo | null;
}

/**
 * 作った PR を、頼んだときのブランチの答えとして入れる（useQuery の setData に渡す）。値でなく関数なのは、作っている間にブランチを切り替えていたら
 * （= キーが替わっていたら）何もしないため（値だと、替わったあとの答えを上書きし、行が読み込み中のまま止まる）
 */
export const createdAnswer = (branch: string | null, pr: PullRequestInfo) => (): PrAnswer => ({ branch, pr });

/** いまのブランチの PR（null = まだない・undefined = 聞いている途中）。ワークツリーの中でブランチを切り替えたあと、新しい答えが届くまで前のブランチの PR を出さない（マージ済みなら［片付ける］が出て、切り替えた先のブランチを消してしまう） */
export const prOfBranch = (answer: PrAnswer | undefined, branch: string | null): PullRequestInfo | null | undefined => (answer?.branch === branch ? answer.pr : undefined);
