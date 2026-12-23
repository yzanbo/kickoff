// ワークツリーを消す前の確かめ: 画面の確認の材料（removalInfo。開いている内蔵ターミナルも。失うものの数え方は loss.ts）と、後始末の確かめ（inspectWorktree = コミットしていない変更・取り込み済みか・取り込んでいないコミット）
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import { countOrZero } from "@shared/worktrees/loss";
import { Invalid, NotFound } from "@/foundation/core/errors";
import { folderStateOf, shownFolderState } from "@/foundation/core/workplace/folderState";
import { branchHeadOf, changedCount, isAncestor } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { countCommits, countOnlyHere, hasRemoteIn, leftoversIn, lossOf } from "./loss";
import type { FinishFacts } from "./report";

/** 取り込み済みかの、Git の外の見分け（github が登録する: ブランチのマージ済みの PR。fork からの同じ名前の PR は除く） */
export interface MergeCheck {
  mergedPull(project: Project, branch: string): Promise<{ number: number; head_sha: string } | null>;
}

/** 消す前の確かめ（finishedText などの元と、控えに使うブランチの先） */
export interface WorktreeFacts extends FinishFacts {
  tip: string | null;
  /** フォルダの様子（present でなければ、フォルダには触らず記録だけを片付ける） */
  folder: FolderState;
}

/**
 * 消す前の確かめ（コミットしていない変更・取り込み済みか・取り込んでいないコミット）。変更がある・あるか分からないときは force でだけ消し、失うもの（ゴミ箱の件の名前・答えの文）と取り込み済みかを伝えるため。
 * 取り込み済み = ブランチの先が本体のブランチに含まれている、または mergeChecks の PR がマージ済みで、PR の最後のコミットが手元の先と同じか祖先（squash・rebase でマージしても見分けられる）。
 * ブランチから外れたワークツリーは、取り込み済みかではなく、消すとどこからもたどれなくなるコミットを数える（ほかのブランチ・タグ・リモートにあるものは、消しても残る）
 */
export async function inspectWorktree(project: Project, worktree: GitWorktree, list: GitWorktree[], mergeChecks: readonly MergeCheck[]): Promise<WorktreeFacts> {
  const repo = project.repo_path;
  const folder = await folderStateOf(repo, worktree.root);
  const changes = folder === "present" ? await changedCount(worktree.root).catch(() => null) : 0;
  const branch = worktree.branch;
  const tip = branch === null ? worktree.head || null : await tipOf(repo, branch);
  if (branch === null) {
    const unmerged = tip ? await countOnlyHere(repo, tip, true, { branches: [], remotes: [] }).catch(() => null) : 0;
    return { folder, branch, changes, merged: null, unmerged, tip };
  }
  return { folder, branch, changes, tip, ...(await mergeFactsOf(project, branch, tip, list, mergeChecks)) };
}

/** ブランチの先（ブランチがまだなければ null）。読めないときに「ない」とみなすと、ブランチを消さずに「消した」と伝え、控えも作らないので断る */
const tipOf = (repo: string, branch: string): Promise<string | null> =>
  branchHeadOf(repo, branch).then(
    (head) => head?.tip ?? null,
    (e: unknown) => Promise.reject(new Invalid(`ブランチ「${branch}」を読めないので、片付けられません（${errorMessage(e)}）`)),
  );

/** ブランチが取り込み済みかと、取り込んでいないコミットの数（tip = ブランチの先。ワークツリーのないブランチにも使う） */
export async function mergeFactsOf(project: Project, branch: string, tip: string | null, list: GitWorktree[], mergeChecks: readonly MergeCheck[]): Promise<Pick<FinishFacts, "merged" | "unmerged">> {
  const repo = project.repo_path;
  const main = list.find((w) => w.main);
  const into = main?.branch ?? null;
  const mainRef = into ? `refs/heads/${into}` : (main?.head ?? null);
  if (!tip || !mainRef) return { merged: null, unmerged: tip ? null : 0 };
  const unmerged = await countCommits(repo, [tip, "--not", mainRef]).catch(() => null);
  // ローカルで取り込んだ: ブランチの先が本体のブランチに含まれている
  if (await isAncestor(repo, tip, mainRef)) return { merged: { via: "local", into: into ?? "本体" }, unmerged: 0 };
  // GitHub などで取り込んだ: PR がマージ済みで、PR に入った最後のコミットのあとに手元で足したコミットがない
  for (const check of mergeChecks) {
    const pr = await check.mergedPull(project, branch).catch(() => null);
    if (pr && (pr.head_sha === tip || (await isAncestor(repo, tip, pr.head_sha)))) return { merged: { via: "github", pr: pr.number }, unmerged };
  }
  return { merged: null, unmerged };
}

/** AI が指したワークツリー（フォルダ・一番上・ブランチの名前・フォルダの名前のどれか。空なら undefined） */
export function findNamedWorktree(list: GitWorktree[], name: string | undefined): GitWorktree | undefined {
  const key = name?.trim();
  return key ? list.find((w) => [w.path, w.root, w.branch, path.basename(w.root)].includes(key)) : undefined;
}

/** ワークツリーの一覧の文（AI に選んでもらうため。本体は除く） */
export function worktreeNames(list: GitWorktree[]): string {
  const names = list.filter((w) => !w.main).map((w) => w.branch ?? w.path);
  return names.length > 0 ? names.join("、") : "（なし）";
}

/**
 * ワークツリーを消す前の確かめ（コミットしていない変更の数・どのリモートにもないコミットの数・プッシュしたことがあるか・開いている内蔵ターミナル）。
 * 数えられなかったことと、ブランチから外れたコミットも返す（0 件と同じ画面にすると、気づかずに失うため）。
 * ターミナルは、消すときに止める範囲と同じく一番上（フォルダごとゴミ箱へ移る）の中を数える
 */
export async function removalInfo(repo: string, target: string, terminalsIn: (root: string) => RunningTerminal[]): Promise<Omit<WorktreeRemovalInfo, "db_connections" | "moving_from">> {
  const worktree = (await listWorktrees(repo, { fresh: true })).find((w) => w.path === target);
  if (!worktree) throw new NotFound("ワークツリーが見つかりません");
  const hasRemote = await hasRemoteIn(repo);
  const loss = await lossOf(repo, worktree, { hasRemote });
  const replaced = (await shownFolderState(repo, worktree.root)) === "replaced";
  return {
    branch: worktree.branch,
    ...leftoversIn(loss),
    changes_unknown: !loss.changes.ok,
    detached_commits: loss.detached ? countOrZero(loss.only_here) : 0,
    commits_unknown: !loss.only_here.ok,
    has_remote: hasRemote,
    // 別のフォルダに替わっていれば、その中のターミナルはこのワークツリーのものではない（消すときも止めない）
    terminals: replaced ? [] : terminalsIn(worktree.root),
  };
}
