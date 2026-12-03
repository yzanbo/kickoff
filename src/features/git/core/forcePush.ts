// 強制プッシュ（履歴の上の帯・ブランチの右クリック・メッセージを書き直す窓）と、その前の見込み（リモートから消えるコミット）。表は branches.ts の BRANCH_ACTIONS に入れる
import type { GitForcePushPreview } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { isAncestor } from "@/foundation/core/workplace/reads";
import { assertRefName, DONE, splitRemoteBranch, upstreamName, type BranchActionRunner } from "./actionKit";
import { assertCommitHash, parentsOf } from "./history";

/** 見込みに並べる消えるコミットの数（確かめの窓に並べる分。数は全部を数える） */
const LOST_SHOWN = 10;

/**
 * 強制プッシュの前の見込み。消えるのは、追いかけ先からたどれて、プッシュする先頭からも、ほかのリモートのブランチからもたどれないコミット
 * （ほかのリモートのブランチに残るものはリモートから消えないため。origin/HEAD は追いかけ先と同じものを指すので除く）。
 * amend なら、最新のコミットを書き直したあとの先頭（親は同じ）としてプッシュする見込み
 */
export async function forcePushPreview(repo: string, branch: string, amend: boolean): Promise<GitForcePushPreview> {
  assertRefName(branch);
  const upstream = await upstreamName(repo, branch);
  if (!upstream) return { upstream: null, upstream_hash: null, pushed: false, lost: 0, lost_commits: [] };
  const [tip, upstreamHash] = await Promise.all([git(repo).text(["rev-parse", `refs/heads/${branch}`]), git(repo).text(["rev-parse", `${branch}@{upstream}`])]);
  const keep = amend ? await parentsOf(repo, tip) : [tip];
  const range = [upstreamHash, "--not", ...keep, `--exclude=${upstream}`, "--exclude=*/HEAD", "--remotes", "--"];
  const [count, log, pushed] = await Promise.all([
    git(repo).text(["rev-list", "--count", ...range]),
    git(repo).run(["log", `--max-count=${LOST_SHOWN}`, "--format=%H%x00%s", ...range]),
    isAncestor(repo, tip, upstreamHash),
  ]);
  const lostCommits = log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash = "", subject = ""] = line.split("\0");
      return { hash, subject };
    });
  return { upstream, upstream_hash: upstreamHash, pushed, lost: Number(count) || 0, lost_commits: lostCommits };
}

/**
 * 追いかけ先へ強制プッシュする（--force-with-lease）。リースは画面が確かめたときの位置（expect）で張る:
 * 裏の自動のフェッチで追いかけ先が動いても、確かめたあとに入ったほかの人のコミットを黙って上書きしないため
 */
export const forcePush: BranchActionRunner<"force_push"> = async (repo, a, net) => {
  assertRefName(a.branch);
  assertCommitHash(a.expect);
  const upstream = await upstreamName(repo, a.branch);
  if (!upstream) throw new Invalid(`${a.branch} は追いかけているリモートのブランチがありません`);
  const { remote, branch: to } = await splitRemoteBranch(repo, upstream);
  try {
    await net.run(["push", "-q", `--force-with-lease=refs/heads/${to}:${a.expect}`, remote, `refs/heads/${a.branch}:refs/heads/${to}`]);
  } catch (e) {
    // リースが外れた（リモートが確かめたときの位置から動いている）
    if (/stale info/.test(String((e as Error).message))) {
      throw new Invalid(`確かめたあとで、「${upstream}」にほかのプッシュが入っています。ほかの人のコミットを消さないよう、強制プッシュを取りやめました。フェッチして中身を確かめてから、やり直してください`);
    }
    throw e;
  }
  return DONE;
};
