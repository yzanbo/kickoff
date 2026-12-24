// PR のブランチを手元のワークツリーに取り出す（GitHub の画面の「レビューコメントで直す」）
import type { GitHubRemote } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { branchMatcher, caseTwinProblem, hasRef } from "@/foundation/core/workplace/reads";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";

/** 取り出す PR（head_repo は元のブランチのあるリポジトリの「持ち主/名前」。消された fork なら null） */
export interface PullHead {
  number: number;
  head_ref: string;
  head_repo: string | null;
}

/** 取り出し方（純粋な関数で決める） */
export interface PullCheckout {
  /** 手元のブランチの名前 */
  branch: string;
  /**
   * 元のブランチがある remote（同じリポジトリ・自分の fork など、手元に remote があるもの）。
   * あれば同じ名前のブランチにして追いかけ（プッシュすれば PR に載る）、なければ連携先の refs/pull/N/head を pr-N に取ってくる（ほかの人の fork）
   */
  remote: string | null;
}

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** PR の取り出し方を決める（元のブランチのリポジトリを remote に持っていればそのブランチ名、なければ pr-N。純粋な関数） */
export function pullCheckoutOf(pr: PullHead, remotes: GitHubRemote[]): PullCheckout {
  const remote = pr.head_repo ? remotes.find((r) => sameRepo(r.repo, pr.head_repo!)) : undefined;
  return remote ? { branch: pr.head_ref, remote: remote.name } : { branch: numberBranch(pr), remote: null };
}

const numberBranch = (pr: PullHead) => `pr-${pr.number}`;

/**
 * 手元で使えるブランチの名前にする。大文字・小文字だけ違うブランチが手元にあると、Mac では同じブランチになり、別のブランチを PR のものとして使ってしまうので、pr-N で取り出す
 * （追いかけ先は元のブランチのまま）。PR の番号がない（CI の実行から来た）か、pr-N も使えなければ断る
 */
async function usableCheckout(repo: string, pr: PullHead, wanted: PullCheckout): Promise<PullCheckout> {
  const twin = await caseTwinProblem(repo, wanted.branch, { advice: "手元のブランチの名前を変えてから、もう一度取り出してください" });
  if (!twin) return wanted;
  const branch = numberBranch(pr);
  if (pr.number === 0 || branch === wanted.branch || (await caseTwinProblem(repo, branch))) throw new Invalid(twin);
  return { ...wanted, branch };
}

/** 手元のブランチを取り出している作業場所（大文字・小文字の違う綴りで取り出していても。branch は手元で使える名前 = usableCheckout の答え） */
async function holderOf(repo: string, branch: string): Promise<GitWorktree | undefined> {
  const [list, same] = await Promise.all([listWorktrees(repo), branchMatcher(repo)]);
  return list.find((w) => w.branch !== null && !w.prunable && same(w.branch, branch));
}

/**
 * PR のブランチのワークツリー（本体も含む）を返す。そのブランチを取り出している作業場所があればそれを、
 * なければブランチを用意して（手元になければ取ってくる。あれば手元のものをそのまま使い、書き換えない）ワークツリーを作る。
 * targetRemote は連携先の remote の名前（refs/pull/N/head を取ってくる先）。取ってくるのは remoteGit（Kernel.workplace.git）。作るのは create（worktrees の WorktreesApi.create）
 */
export async function checkoutPullWorktree(repo: string, pr: PullHead, remotes: GitHubRemote[], targetRemote: string, remoteGit: RemoteGit, create: (branch: string) => Promise<GitWorktree | undefined>): Promise<GitWorktree> {
  // 取り出している作業場所の綴りより先に、手元のブランチの名前で決める: 無関係の Fix を git switch fix と打って取り出していると、作業場所は「fix」と答える
  const checkout = await usableCheckout(repo, pr, pullCheckoutOf(pr, remotes));
  const found = await holderOf(repo, checkout.branch);
  if (found) return found;
  await ensurePullBranch(repo, pr, checkout, targetRemote, remoteGit);
  const made = await create(checkout.branch);
  if (!made) throw new Error(`ワークツリーを作れませんでした: ${checkout.branch}`);
  return made;
}

/** PR の手元のブランチを用意する（手元になければ取ってくる。あれば手元のものをそのまま使い、書き換えない） */
async function ensurePullBranch(repo: string, pr: PullHead, { branch, remote }: PullCheckout, targetRemote: string, remoteGit: RemoteGit): Promise<void> {
  if (await hasRef(repo, `refs/heads/${branch}`)) return;
  if (remote) {
    await remoteGit(repo).run(["fetch", remote, `+refs/heads/${pr.head_ref}:refs/remotes/${remote}/${pr.head_ref}`]);
    await git(repo).run(["branch", "--track", branch, `refs/remotes/${remote}/${pr.head_ref}`]);
  } else {
    await remoteGit(repo).run(["fetch", targetRemote, `refs/pull/${pr.number}/head:refs/heads/${branch}`]);
  }
}

/**
 * PR のブランチを本体に取り出す（GitHub の画面の「チェックアウト」で本体を選んだとき）。
 * ほかのワークツリーで取り出しているブランチは本体に取り出せないので 400。まだコミットしていない変更は git switch がそのまま持っていく
 * （ぶつかるなら git が断る。画面が前に確かめる）。取り出したブランチの名前を返す
 */
export async function checkoutPullMain(repo: string, pr: PullHead, remotes: GitHubRemote[], targetRemote: string, remoteGit: RemoteGit): Promise<string> {
  const checkout = await usableCheckout(repo, pr, pullCheckoutOf(pr, remotes));
  const { branch } = checkout;
  const holder = await holderOf(repo, branch);
  if (holder?.main) return branch;
  if (holder) throw new Invalid(`ブランチ ${branch} はワークツリー（${holder.path}）で取り出しているので、本体には取り出せません。そのワークツリーで作業してください`);
  await ensurePullBranch(repo, pr, checkout, targetRemote, remoteGit);
  await git(repo).run(["switch", "-q", branch]);
  return branch;
}
