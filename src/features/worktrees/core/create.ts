// ワークツリーを作る（置き場所・使い回し・node_modules の複製）。作る道（API・新しいチャット・PR・ゴミ箱から戻す）はどれも WorktreeService.create を通る
import fs from "node:fs/promises";
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import { worktreeBaseLabel } from "@shared/foundation/worktreeBase";
import { CommandError, runCommand } from "@/foundation/core/system/exec";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { noteAdded, noteEnvStarted, unfinishedProblem } from "@/foundation/core/workplace/cutOff";
import { folderStateOf } from "@/foundation/core/workplace/folderState";
import { git } from "@/foundation/core/workplace/git";
import type { WorktreeHow, WorktreeMaking } from "@/foundation/core/workplace/kit";
import { assertBranchName, branchMatcher, gitPrefix, hasRef, isIgnored, shaOf } from "@/foundation/core/workplace/reads";
import { branchesInUse, forgetWorktrees, goneRecordProblem, listWorktrees, repoTop, WORKTREE_TIMEOUT_MS, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import { branchTaken, originChanged, type WorktreeOrigin } from "./bases/origin";

/** 新しいワークツリーへ、本体から写すフォルダ（Git で無視していて、作り直すのに時間がかかるもの） */
const CARRY_DIRS = ["node_modules"];

/** 写したフォルダか（一番上からの相対。フォルダは「/」で終わる。本体のものがリンクなら、写したものもリンクで「/」は付かない。プロジェクトのフォルダがリポジトリの中のフォルダなら、その中にも写す） */
export const isCarriedDir = (file: string) => CARRY_DIRS.includes(path.basename(file));

/**
 * 作ったばかりのワークツリーを、すぐ作業できるようにする: 本体の node_modules などを APFS の複製（cp -c。中身を共有するので容量はほぼ増えない）で写す。
 * 本物のフォルダとして写すので、ワークツリーで npm install しても本体は変わらず、リンク先をたどらない道具（Vite の配信の制限など）でも困らない。
 * Git で無視していないもの・ワークツリーにすでにあるもの・本体にないものは写さない。写せなくても（APFS でないなど）ワークツリーの作成は失敗させない。
 * signal で止めたら、写しかけを残したまま理由の例外を投げる（消すのには時間がかかるので、片付ける側がワークツリーごと消す）
 */
export async function prepareWorktree(repo: string, target: string, signal?: AbortSignal): Promise<string[]> {
  const carried: string[] = [];
  for (const dir of CARRY_DIRS) {
    const from = path.join(repo, dir);
    const to = path.join(target, dir);
    if (!(await fs.stat(from).catch(() => null))?.isDirectory()) continue;
    if (await fs.stat(to).catch(() => null)) continue;
    if (!(await isIgnored(repo, dir))) continue;
    try {
      await runCommand("cp", ["-c", "-R", from, to], { timeout: 120_000, signal });
      carried.push(dir);
    } catch (e) {
      signal?.throwIfAborted();
      console.warn(`[worktree] ${dir} を写せませんでした`, e);
      await fs.rm(to, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return carried;
}

/**
 * git が始めずに断った・作れずに自分で片付けたか。取り出し終えたあとのフックの失敗は、フックの終了コードになり、128 のこともある（中の git が失敗したときなど）。
 * git は取り出し終えると標準出力に 1 行（HEAD is now at …）出し、断ったときは何も出さないので、それで見分ける
 */
const refusedByGit = (e: unknown): boolean => e instanceof CommandError && e.code === 128 && e.stdout === "";

/** 新しいブランチを作る（追いかける先は付けない）。作れなければ notMade を呼んで投げる */
async function makeBranch(repo: string, branch: string, sha: string, notMade: () => void): Promise<void> {
  try {
    await git(repo).run(["branch", "--no-track", branch, sha]);
  } catch (e) {
    notMade();
    throw (await hasRef(repo, `refs/heads/${branch}`)) ? new Conflict(branchTaken(branch)) : e;
  }
}

export interface AddedWorktree {
  list: GitWorktree[];
  how: WorktreeHow;
}

/**
 * ワークツリーを作る。ブランチがなければ origin の元（省けば本体のいまのコミット）から作り、あればそのブランチを取り出す。
 * 置き場所は worktreePathFor で決める。同じリポジトリのほかのプロジェクト（リポジトリの中の別のフォルダ）が、同じブランチでもう作っていれば、それを使う。
 * プロジェクトのフォルダがリポジトリの中のフォルダで、取り出すコミットにそのフォルダがなければ（まだコミットしていない）、ワークツリーの中に出てこないので断る（400）。
 * 作ったら、本体の node_modules などを写してすぐ作業できるようにし（prepareWorktree。リポジトリの一番上の分も）、onCreated に作ったワークツリーを渡す
 * （ワークツリーの実行環境。もうあるワークツリーを使い回したときは呼ばない）。
 * making で途中で止められる: git worktree add は止めず（途中で止めると、全部のファイルが変更に見えるワークツリーが残る）、終わってから合図を見る。node_modules を写す間は止める。
 * 新しいブランチには、追いかける先を付けない。onlyNew なら、もうあるブランチ・ワークツリーは使わずに断る（元を決めてからここまでの間に、ほかが作ったとき）
 */
export async function addWorktree(repo: string, branch: string, { origin, onlyNew = false, onCreated, making }: { origin?: WorktreeOrigin; onlyNew?: boolean; onCreated?: (worktree: GitWorktree) => Promise<void>; making?: WorktreeMaking } = {}): Promise<AddedWorktree> {
  await assertBranchName(branch);
  const [target, prefix] = await Promise.all([worktreeRootFor(repo, branch), gitPrefix(repo)]);
  const exists = await hasRef(repo, `refs/heads/${branch}`);
  if (onlyNew && exists) throw new Conflict(branchTaken(branch));
  if (origin && origin.takes !== exists) throw new Conflict(originChanged(branch));
  const existing = (await listWorktrees(repo, { fresh: true })).find((w) => w.root === target);
  const there = await fs.stat(target).catch(() => null);
  // ロックした記録には、フォルダがなくても、ふつうのフォルダに替わっていても prunable が付かない
  if (existing && there && existing.branch === branch && (await folderStateOf(repo, target)) === "present") {
    const problem = await unfinishedProblem(repo, existing);
    if (problem) throw new Conflict(problem);
    return { list: await listWorktrees(repo), how: "reused" };
  }
  if (there) throw new Conflict(`フォルダがすでにあります: ${target}`);
  const gone = await goneRecordProblem(repo, branch);
  if (gone) throw new Conflict(gone);
  const same = await branchMatcher(repo);
  const user = exists ? (await branchesInUse(repo)).find((used) => same(used.branch, branch))?.worktree : undefined;
  if (user) throw new Conflict(`ブランチ「${branch}」は${user.main ? "本体" : `ワークツリー（${user.root}）`}で使っているので、取り出せません。別の名前にしてください`);
  if (prefix) {
    const from = exists ? `refs/heads/${branch}` : (origin?.base?.sha ?? "HEAD");
    const present = await git(repo).ok(["cat-file", "-e", `${from}:${prefix}`]);
    if (!present) {
      const place = exists ? `ブランチ ${branch}` : origin?.start ? worktreeBaseLabel(origin.start) : "いまのコミット";
      throw new Invalid(`プロジェクトフォルダ（${prefix}）が ${place} にまだないため、ワークツリーに出てきません。先にフォルダをコミットしてください`);
    }
  }
  const how = exists ? "checked_out" : "branched";
  const sha = exists ? await shaOf(repo, `refs/heads/${branch}`) : (origin?.base?.sha ?? (await shaOf(repo, "HEAD")));
  making?.onMaking?.({ how, sha });
  making?.signal?.throwIfAborted();
  // ブランチは先に作る（worktree add の -b だと、断られたとき、ほかが同じ名前で作ったのか、作ったあとで失敗したのかを見分けられない）
  const branched = !exists && sha !== null;
  if (branched) await makeBranch(repo, branch, sha, () => making?.onMaking?.(null));
  // 予約の用意は途中でやめることがあるので、取り出しのフックが作ったものを、利用者が足したものと見分けられるようにする
  const noteMade = async () => {
    if (making) await noteAdded(repo, target, isCarriedDir).catch(() => {});
  };
  try {
    await git(repo, { timeout: WORKTREE_TIMEOUT_MS }).run(["worktree", "add", ...(exists || branched ? [target, branch] : ["-b", branch, target])]);
  } catch (e) {
    forgetWorktrees(repo);
    // Git が断ったなら、そこにあるワークツリーは、確かめたあとでほかが作ったもの（フックの失敗なら、作ったワークツリーが残る）
    if (refusedByGit(e)) {
      const other = (await listWorktrees(repo, { fresh: true }).catch(() => [])).find((w) => w.root === target);
      if (other?.branch === branch) making?.onMaking?.(null);
    } else await noteMade();
    throw e;
  }
  forgetWorktrees(repo);
  await noteMade();
  making?.signal?.throwIfAborted();
  const top = await repoTop(repo);
  if (prefix) await prepareWorktree(path.join(top, prefix), path.join(target, prefix), making?.signal);
  await prepareWorktree(top, target, making?.signal);
  const list = await listWorktrees(repo);
  const made = list.find((w) => w.root === target);
  if (made && onCreated) {
    // 印を付けられなくても作成は続ける（途中で切れたとき、.env をほかの誰かのものとして残すだけ）
    if (making) await noteEnvStarted(repo, target).catch(() => {});
    await onCreated(made);
  }
  making?.signal?.throwIfAborted();
  return { list, how };
}
