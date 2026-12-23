// 強制プッシュ（履歴のボタンの行・ブランチの右クリック・メッセージを書き直すダイアログ）と、その前の見込み（リモートから消えるコミット）。表は branches.ts の BRANCH_ACTIONS に入れる
import type { GitForcePushPreview } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git, isStaleLease } from "@/foundation/core/workplace/git";
import { isAncestor, trackingOf } from "@/foundation/core/workplace/reads";
import { trackingName, type Tracking } from "@shared/foundation/tracking";
import { assertRefName, DONE, readLost, type BranchActionRunner } from "./actionKit";
import { assertCommitHash, parentsOf } from "./history";

/**
 * 上書きする追いかけ先と、その手元の記録（refs/remotes/…。フェッチの設定によっては、リモートの名前と違う所に置かれる）。
 * リモートから消えた・手元に記録がないなら、上書きする中身を確かめられないので、追いかけ先がないのと同じ null。
 * 短くした名前（rev-parse --abbrev-ref）は使わない: 手元に「origin/main」という名前のブランチがあると「remotes/origin/main」になる
 */
async function overwritten(repo: string, branch: string): Promise<{ to: Tracking; ref: string } | null> {
  const to = await trackingOf(repo, assertRefName(branch));
  if (!to || to.gone) return null;
  const ref = (await git(repo).maybe(["rev-parse", "--symbolic-full-name", `${branch}@{upstream}`])).trim();
  return ref.startsWith("refs/remotes/") ? { to, ref } : null;
}

/**
 * 強制プッシュの前の見込み。消えるのは、追いかけ先からたどれて、プッシュする先頭からも、ほかのリモートのブランチからもたどれないコミット
 * （ほかのリモートのブランチに残るものはリモートから消えないため。origin/HEAD は追いかけ先と同じものを指すので除く）。
 * amend なら、最新のコミットを書き直したあとの先頭（親は同じ）としてプッシュする見込み
 */
export async function forcePushPreview(repo: string, branch: string, amend: boolean): Promise<GitForcePushPreview> {
  const target = await overwritten(repo, branch);
  if (!target) return { upstream: null, upstream_hash: null, pushed: false, lost: 0, lost_commits: [] };
  const [tip, upstreamHash] = await Promise.all([git(repo).text(["rev-parse", `refs/heads/${branch}`]), git(repo).text(["rev-parse", target.ref])]);
  const keep = amend ? await parentsOf(repo, tip) : [tip];
  const range = [upstreamHash, "--not", ...keep, `--exclude=${target.ref.slice("refs/remotes/".length)}`, "--exclude=*/HEAD", "--remotes", "--"];
  const [lost, pushed] = await Promise.all([readLost(repo, range), isAncestor(repo, tip, upstreamHash)]);
  return { upstream: trackingName(target.to), upstream_hash: upstreamHash, pushed, ...lost };
}

/**
 * 追いかけ先へ強制プッシュする（--force-with-lease）。リースは画面が確かめたときの位置（expect）で張る:
 * 裏の自動のフェッチで追いかけ先が動いても、確かめたあとに入ったほかの人のコミットを黙って上書きしないため
 */
export const forcePush: BranchActionRunner<"force_push"> = async (repo, a, net) => {
  assertCommitHash(a.expect);
  const target = await overwritten(repo, a.branch);
  if (!target) throw new Invalid(`${a.branch} は追いかけているリモートのブランチがありません`);
  const { remote, branch: to } = target.to;
  try {
    await net.run(["push", "-q", `--force-with-lease=refs/heads/${to}:${a.expect}`, remote, `refs/heads/${a.branch}:refs/heads/${to}`]);
  } catch (e) {
    if (isStaleLease(e)) {
      throw new Invalid(`確かめたあとで、「${trackingName(target.to)}」にほかのプッシュが入っています。ほかの人のコミットを消さないよう、強制プッシュを取りやめました。フェッチして中身を確かめてから、やり直してください`);
    }
    throw e;
  }
  return DONE;
};
