// プロジェクトの連携先の GitHub のリポジトリ（git の remote から決める。fork なら元のリポジトリ（upstream）を先に選ぶ）
import { GITHUB_HOSTS, isGitHubHost, parseRemoteUrl } from "@shared/foundation/codeHost";
import { headRemoteOf } from "@shared/foundation/tracking";
import type { GitHubRemote } from "@shared/git/types";
import { git } from "@/foundation/core/workplace/git";
import { listRemotes, trackingOf } from "@/foundation/core/workplace/reads";

/**
 * remote の URL から GitHub のホストと「持ち主/名前」を読む（hosts にないホストなら null。https・ssh://・git@ の形。純粋な関数）。
 * ホストは小文字にそろえる
 */
export function parseGitHubUrl(url: string, hosts: readonly string[] = GITHUB_HOSTS): { host: string; repo: string } | null {
  const parsed = parseRemoteUrl(url);
  if (!parsed) return null;
  return isGitHubHost(parsed.host, hosts) ? { host: parsed.host, repo: `${parsed.owner}/${parsed.name}` } : null;
}

/**
 * git remote -v の出力から、GitHub の remote の一覧を作る（取ってくる側の URL。同じ名前は 1 つ。純粋な関数）。
 * 部分クローン（--filter）の remote は行の終わりに「 [blob:none]」のような絞り方が付くので、それも読む
 */
export function parseGitHubRemotes(out: string): GitHubRemote[] {
  const remotes: GitHubRemote[] = [];
  for (const line of out.split("\n")) {
    const m = /^(\S+)\t(\S+) \(fetch\)(?: \[[^\]]*\])?$/.exec(line.trim());
    if (!m || remotes.some((r) => r.name === m[1])) continue;
    const parsed = parseGitHubUrl(m[2]);
    if (parsed) remotes.push({ name: m[1], host: parsed.host, repo: parsed.repo, url: m[2] });
  }
  return remotes;
}

/**
 * 自動で選ぶ連携先（gh と同じ順: gh repo set-default で決めたもの → upstream → origin → ほかの最初のもの。なければ null。純粋な関数）。
 * fork なら upstream（元のリポジトリ）に PR を出し、issue・PR もそこを見る
 */
export function autoGitHubRemote(remotes: GitHubRemote[], ghDefault: string | null): GitHubRemote | null {
  return (
    remotes.find((r) => r.name === ghDefault) ?? remotes.find((r) => r.name === "upstream") ?? remotes.find((r) => r.name === "origin") ?? remotes[0] ?? null
  );
}

/** GitHub の remote の一覧と、gh repo set-default で決めた remote（git config の remote.<名前>.gh-resolved = base） */
export async function readGitHubRemotes(repo: string): Promise<{ remotes: GitHubRemote[]; ghDefault: string | null }> {
  const [remotes, resolved] = await Promise.all([
    git(repo).run(["remote", "-v"]).then(parseGitHubRemotes, () => []),
    git(repo).maybe(["config", "--get-regexp", "^remote\\..*\\.gh-resolved$"]),
  ]);
  const base = resolved
    .split("\n")
    .map((line) => /^remote\.(.+)\.gh-resolved (\S+)$/.exec(line.trim()))
    .find((m) => m && m[2] === "base");
  return { remotes, ghDefault: base ? base[1] : null };
}

/** gh に渡す連携先（host = GitHub のホスト。repo = 「持ち主/名前」。headOwner = 手元のブランチを置くリモートの持ち主。fork からの PR の head に使う） */
export interface GitHubTarget {
  host: string;
  repo: string;
  headOwner: string;
}

/**
 * 連携先を決める（chosen = プロジェクトで選んだ remote の名前。null・もうない remote なら自動）。GitHub の remote がなければ null。
 * head の持ち主は、ブランチが決まっていないときの見込み（ふつうは origin にプッシュするので、その持ち主。なければ連携先の持ち主）。ブランチが決まっていれば resolveBranchTarget を使う
 */
export function pickGitHubTarget(remotes: GitHubRemote[], ghDefault: string | null, chosen: string | null): GitHubTarget | null {
  const target = remotes.find((r) => r.name === chosen) ?? autoGitHubRemote(remotes, ghDefault);
  if (!target) return null;
  const push = remotes.find((r) => r.name === "origin") ?? target;
  return { host: target.host, repo: target.repo, headOwner: ownerOf(push.repo) };
}

/** 「持ち主/名前」の持ち主 */
export const ownerOf = (repo: string) => repo.split("/")[0];

/** プロジェクトの連携先（git の remote を読んで決める） */
export async function resolveGitHubTarget(repo: string, chosen: string | null): Promise<GitHubTarget | null> {
  const { remotes, ghDefault } = await readGitHubRemotes(repo);
  return pickGitHubTarget(remotes, ghDefault, chosen);
}

/** 手元のブランチごとの、PR の head の持ち主（同じ名前のブランチを置くリモートの持ち主。GitHub のリモートと分からないものは入れない） */
export async function readHeadOwners(repo: string, branches: readonly string[]): Promise<Map<string, string>> {
  const [{ remotes }, names] = await Promise.all([readGitHubRemotes(repo), listRemotes(repo)]);
  const owners = new Map<string, string>();
  for (const branch of branches) {
    const name = headRemoteOf(branch, await trackingOf(repo, branch), names);
    const remote = remotes.find((r) => r.name === name);
    if (remote) owners.set(branch, ownerOf(remote.repo));
  }
  return owners;
}

/** 手元のブランチの PR を見る・作るときの連携先（head の持ち主を、そのブランチを置くリモートで決める。読めなければ連携先だけで決めたもの） */
export async function resolveBranchTarget(repo: string, chosen: string | null, branch: string): Promise<GitHubTarget | null> {
  const target = await resolveGitHubTarget(repo, chosen);
  if (!target) return null;
  const owners = await readHeadOwners(repo, [branch]).catch(() => null);
  return { ...target, headOwner: owners?.get(branch) ?? target.headOwner };
}
