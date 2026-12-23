// ワークツリーを消すと失うものを数える（消す前の確認・全変更・片付けの確かめで同じ数え方。git が失敗したら 0 件とせず、数えられなかったことを返す）
import { errorMessage } from "@shared/foundation/errors";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import { countOrZero, type Counted, type WorktreeLoss } from "@shared/worktrees/loss";
import { folderStateOf } from "@/foundation/core/workplace/folderState";
import { git } from "@/foundation/core/workplace/git";
import { changedCount, knownCommits, listRemotes, shaOf } from "@/foundation/core/workplace/reads";

/** 一緒に消すもの（まとめて除いて数える。同じコミットを指すブランチを 2 つ消すと、互いに「相手にある」と数えて注意が出ないため） */
export interface AlsoDeleting {
  branches: readonly string[];
  /** リモートのブランチ（「origin/feat-x」） */
  remotes: readonly string[];
  /** マージ済みの PR の最後のコミット（squash でマージすると、取り込んだのに、どのブランチからもたどれないと数えてしまうため） */
  merged?: readonly string[];
}

/** 数える相手（ワークツリーか、ワークツリーのないブランチ。root が null なら、失う変更はない） */
export type LossTarget = Pick<GitWorktree, "branch" | "head"> & { root: string | null; main?: boolean };

const NONE: Counted = { ok: true, count: 0 };

async function counted(read: () => Promise<number>): Promise<Counted> {
  try {
    const count = await read();
    return Number.isInteger(count) ? { ok: true, count } : { ok: false, reason: "数を読み取れませんでした" };
  } catch (e) {
    return { ok: false, reason: errorMessage(e) };
  }
}

/** コミットの数（除くものは --not のあとに並べる。git が失敗したら投げる） */
export const countCommits = async (repo: string, args: readonly string[]): Promise<number> => Number(await git(repo).text(["rev-list", "--count", ...args]));

/** 除く: リモートの記録（一緒に消すものは残す）と、マージ済みの PR のコミット */
const withoutRemotes = (also: AlsoDeleting): string[] => [...also.remotes.map((r) => `--exclude=${r}`), "--remotes", ...(also.merged ?? [])];

/** リポジトリにリモートがあるか（なければプッシュの話はしない） */
export const hasRemoteIn = async (repo: string): Promise<boolean> => (await listRemotes(repo).catch(() => [])).length > 0;

/**
 * どのブランチ・リモートの記録（外れたワークツリーなら、タグも）からもたどれないコミットの数（also.merged は、手元にあるものだけを渡す。ないと git が失敗する）。
 * --branches・--remotes と組む --exclude は、refs/heads/ などを付けない名前で書く
 */
export const countOnlyHere = (repo: string, tip: string, detached: boolean, also: AlsoDeleting): Promise<number> =>
  countCommits(repo, [tip, "--not", ...also.branches.map((b) => `--exclude=${b}`), "--branches", ...(detached ? ["--tags"] : []), ...withoutRemotes(also)]);

/**
 * 消すと失うもの。相手のブランチは、消すかを選ぶ前でも除いて数える（ブランチも消すと、いくつ失うかを出すため）。
 * git は 1 つずつ流す（全変更が同時に流す数を絞るため）
 */
export async function lossOf(repo: string, target: LossTarget, opts: { hasRemote: boolean; also?: AlsoDeleting }): Promise<WorktreeLoss> {
  const { branch, root } = target;
  const also: AlsoDeleting = {
    branches: [...new Set([...(branch ? [branch] : []), ...(opts.also?.branches ?? [])])],
    remotes: opts.also?.remotes ?? [],
    merged: [...(await knownCommits(repo, opts.also?.merged ?? []).catch(() => []))],
  };
  // ワークツリーは一番上ごと消えるので、変更は一番上から数える（フォルダがない・別のものなら、失う変更はない）
  const changes = await counted(async () => (root !== null && (target.main || (await folderStateOf(repo, root)) === "present") ? changedCount(root) : 0));
  const tip = (branch ? await shaOf(repo, `refs/heads/${branch}`) : target.head) || null;
  const base = { tip, detached: branch === null, changes, has_remote: opts.hasRemote };
  if (tip === null) {
    const unknown: Counted = { ok: false, reason: "いまのコミットが分かりません" };
    return { ...base, unpushed: unknown, only_here: unknown, pushed: false };
  }
  const unpushed = opts.hasRemote ? await counted(() => countCommits(repo, [tip, "--not", ...withoutRemotes(also)])) : NONE;
  const only_here = await counted(() => countOnlyHere(repo, tip, branch === null, also));
  const pushed = branch !== null && (await git(repo).ok(["rev-parse", "--verify", "--quiet", `${branch}@{upstream}`]));
  return { ...base, unpushed, only_here, pushed };
}

/**
 * 作業場所に残っているもののおおよその数（消す確認と全変更）。数えられなければ 0、ブランチから外れていれば、コミットは数えない
 * （どちらの画面も「このブランチの」コミットとして出すため。消す確認は、数えられなかったことと外れたコミットを inspect.ts の removalInfo が添える）
 */
export function leftoversIn(loss: WorktreeLoss): Pick<WorktreeRemovalInfo, "changes" | "unpushed" | "only_here" | "pushed"> {
  const commits = (c: Counted) => (loss.detached ? 0 : countOrZero(c));
  return { changes: countOrZero(loss.changes), unpushed: commits(loss.unpushed), only_here: commits(loss.only_here), pushed: loss.pushed };
}
