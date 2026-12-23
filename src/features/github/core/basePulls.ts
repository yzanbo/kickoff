// ワークツリーの元のブランチの PR が、GitHub でマージされたかを見つけて worktrees に渡す（PR の見張りが取った一覧を使い、GitHub には聞き足さない）。
// ここで見るのは名前と、PR の元のブランチがあるリポジトリだけ。その元のマージかは、worktrees が手元の Git で確かめる
import type { GitHubRemote } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import type { GitApi } from "@/features/git/core/index";
import type { BasePull, WorktreesApi } from "@/features/worktrees/core/index";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { fetchPullHead, hasCommit } from "./pullHead";
import type { BranchPullRequest } from "./pulls";
import { isPrFrom, prHeadReader, type GitHubTarget } from "./target";

/** PR の最後のコミットを取りに行く回数の上限（起動している間。消えた PR を、見張りのたびに取りに行かない） */
const MAX_TRIES = 3;

export interface BasePullsDeps {
  bases: WorktreesApi["bases"];
  /** リモートとやりとりする git（プロジェクトのアカウントで） */
  remoteGit: RemoteGit;
  withRepoLock: GitApi["withRepoLock"];
  /** GitHub のリモートの一覧 */
  remotes(repo: string): Promise<GitHubRemote[]>;
}

export class BasePulls {
  /** 取りに行った回数（`フォルダ:コミット`） */
  private readonly tries = new Map<string, number>();

  constructor(private readonly deps: BasePullsDeps) {}

  /** 見張りが取った PR の一覧（target = その連携先）から、元のブランチのマージ済みの PR を渡す */
  async follow(project: Pick<Project, "id" | "repo_path">, target: GitHubTarget, prs: readonly BranchPullRequest[]): Promise<void> {
    const merged = prs.filter((p) => p.merge !== null);
    if (merged.length === 0) return;
    const watched = (await this.deps.bases.watched(project.id)).filter((w) => merged.some((p) => p.branch === w.branch));
    if (watched.length === 0) return;
    const headOf = await prHeadReader(project.repo_path, target);
    const found: BasePull[] = [];
    for (const { ref, branch, remote, since } of watched) {
      const head = await headOf(branch, remote);
      if (head === null) continue;
      for (const { number, branch: from, merge, ...pr } of merged) {
        if (merge === null || from !== branch || !isPrFrom(head, pr) || Date.parse(merge.merged_at) <= Date.parse(since)) continue;
        found.push({ ref, number, ...merge });
      }
    }
    if (found.length === 0) return;
    await this.fetchMissing(project.repo_path, target, found);
    await this.deps.bases.merged(project.id, found);
  }

  /** PR の最後のコミットが手元になければ取ってくる（ブランチが消えたあとは、ふつうのフェッチでは入らない）。取れなければ、次の見張りでまた試す */
  private async fetchMissing(repo: string, target: GitHubTarget, pulls: readonly BasePull[]): Promise<void> {
    const missing: BasePull[] = [];
    for (const pull of pulls) if (!(await hasCommit(repo, pull.head_sha))) missing.push(pull);
    if (missing.length === 0) return;
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const url = (await this.deps.remotes(repo)).find((r) => same(r.host, target.host) && same(r.repo, target.repo))?.url;
    if (url === undefined) return;
    for (const { number, head_sha } of missing) {
      // 同じ PR を、手元とリモートの 2 つの元が指すことがある。前の回で入ったものは、もう取りに行かない
      if (await hasCommit(repo, head_sha)) continue;
      const key = `${repo}:${head_sha}`;
      const tries = this.tries.get(key) ?? 0;
      if (tries >= MAX_TRIES) continue;
      this.tries.set(key, tries + 1);
      await this.deps.withRepoLock(repo, "user", () => fetchPullHead(this.deps.remoteGit(repo), url, number)).catch(() => undefined);
    }
  }
}
