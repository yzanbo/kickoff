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

/** gh に渡す連携先（host = GitHub のホスト。repo = 「持ち主/名前」） */
export interface GitHubTarget {
  host: string;
  repo: string;
}

/** 手元のブランチの PR を見る・作るときの連携先（headOwner = そのブランチのプッシュ先の持ち主。fork からの PR の head に使う。GitHub のリポジトリと決められなければ null） */
export interface BranchTarget extends GitHubTarget {
  headOwner: string | null;
}

/** 連携先を決める（chosen = プロジェクトで選んだ remote の名前。null・もうない remote なら自動）。GitHub の remote がなければ null */
export function pickGitHubTarget(remotes: GitHubRemote[], ghDefault: string | null, chosen: string | null): GitHubTarget | null {
  const target = remotes.find((r) => r.name === chosen) ?? autoGitHubRemote(remotes, ghDefault);
  return target ? { host: target.host, repo: target.repo } : null;
}

/** 「持ち主/名前」の持ち主 */
export const ownerOf = (repo: string) => repo.split("/")[0];

/** プロジェクトの連携先（git の remote を読んで決める） */
export async function resolveGitHubTarget(repo: string, chosen: string | null): Promise<GitHubTarget | null> {
  const { remotes, ghDefault } = await readGitHubRemotes(repo);
  return pickGitHubTarget(remotes, ghDefault, chosen);
}

/**
 * git remote -v の出力から、リモートごとのプッシュ先の持ち主を読む（純粋な関数）。ブランチが実際に届くのはプッシュする側の URL（remote.<名前>.pushurl で、取ってくる側と違うことがある）。
 * 1 つのリモートに持ち主の違うプッシュ先が 2 つ以上あれば、どちらの PR か決められないので入れない
 */
export function parsePushOwners(out: string): Map<string, string> {
  const owners = new Map<string, string | null>();
  for (const line of out.split("\n")) {
    const m = /^(\S+)\t(\S+) \(push\)$/.exec(line.trim());
    const parsed = m && parseGitHubUrl(m[2]);
    if (!parsed) continue;
    const owner = ownerOf(parsed.repo);
    const before = owners.get(m[1]);
    owners.set(m[1], before === undefined || before?.toLowerCase() === owner.toLowerCase() ? owner : null);
  }
  return new Map([...owners].filter((entry): entry is [string, string] => entry[1] !== null));
}

/** 手元のブランチごとの、PR の head の持ち主（同じ名前のブランチを置くリモートの、プッシュ先の持ち主。決められないものは入れない。Git が失敗したら投げる） */
export async function readHeadOwners(repo: string, branches: readonly string[]): Promise<Map<string, string>> {
  const [remotes, names] = await Promise.all([git(repo).run(["remote", "-v"]).then(parsePushOwners), listRemotes(repo)]);
  const owners = new Map<string, string>();
  for (const branch of branches) {
    const name = headRemoteOf(branch, await trackingOf(repo, branch), names);
    const owner = name === null ? undefined : remotes.get(name);
    if (owner !== undefined) owners.set(branch, owner);
  }
  return owners;
}

/** 手元のブランチの PR を見る・作るときの連携先（持ち主を決められないときに連携先の持ち主とみなすと、ほかの人の同じ名前のブランチの PR を取り違えるので、null のまま返す） */
export async function resolveBranchTarget(repo: string, chosen: string | null, branch: string): Promise<BranchTarget | null> {
  const target = await resolveGitHubTarget(repo, chosen);
  return target && { ...target, headOwner: (await readHeadOwners(repo, [branch])).get(branch) ?? null };
}
