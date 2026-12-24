// プロジェクトの連携先の GitHub のリポジトリ（git の remote から決める。fork なら元のリポジトリ（upstream）を先に選ぶ）
import { GITHUB_HOSTS, isGitHubHost, isSshAliasHost, looksLikeGitHubHost, parseRemoteUrl } from "@shared/foundation/codeHost";
import { headRemoteOf } from "@shared/foundation/tracking";
import type { GitHubRemote } from "@shared/git/types";
import { git } from "@/foundation/core/workplace/git";
import { branchTrackingOf, listRemotes } from "@/foundation/core/workplace/reads";
import type { LinkedRemote } from "@/features/worktrees/core";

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

/**
 * 手元のブランチの PR の head があるリポジトリ（fork = fork の持ち主。null なら連携先そのもの）。
 * 連携先を読めない（リモートが全部 SSH の別名）ときは、gh が選ぶ連携先から見て fork か分からないので、持ち主（owner）だけを持つ
 */
export type PrHead = { fork: string | null } | { owner: string };

/**
 * 手元のブランチの PR を見る・作るときの相手（target = 連携先。読めなければ null で、gh がフォルダの remote から決める。
 * head = そのブランチのプッシュ先。GitHub のどのリポジトリか決められなければ null）
 */
export interface BranchTarget {
  target: GitHubTarget | null;
  head: PrHead | null;
}

/** 連携先の remote を決める（chosen = プロジェクトで選んだ remote の名前。null・もうない remote なら自動）。GitHub の remote がなければ null */
const pickGitHubRemote = (remotes: GitHubRemote[], ghDefault: string | null, chosen: string | null): GitHubRemote | null => remotes.find((r) => r.name === chosen) ?? autoGitHubRemote(remotes, ghDefault);

/** 連携先を決める（決まりは pickGitHubRemote） */
export function pickGitHubTarget(remotes: GitHubRemote[], ghDefault: string | null, chosen: string | null): GitHubTarget | null {
  const target = pickGitHubRemote(remotes, ghDefault, chosen);
  return target ? { host: target.host, repo: target.repo } : null;
}

const ownerOf = (repo: string) => repo.split("/")[0];
const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * プッシュ先のリポジトリ（「持ち主/名前」）を、連携先から見た head にする（純粋な関数）。持ち主が同じで名前が違えば null: gh には「持ち主:ブランチ」でしか渡せず、
 * 連携先の同じ名前のブランチと区別できない
 */
export function prHeadOf(target: string, pushed: string): PrHead | null {
  if (sameText(target, pushed)) return { fork: null };
  return sameText(ownerOf(target), ownerOf(pushed)) ? null : { fork: ownerOf(pushed) };
}

/** その PR が手元のブランチのものか（ブランチの名前は呼ぶ側が見る。fork は 1 人に 1 つなので、名前でなく持ち主で比べる = GitHub で名前を変えたあとも見つかる。純粋な関数） */
export function isPrFrom(head: PrHead, pr: { head_owner: string; is_cross: boolean }): boolean {
  if ("owner" in head) return sameText(head.owner, pr.head_owner);
  return head.fork === null ? !pr.is_cross : pr.is_cross && sameText(head.fork, pr.head_owner);
}

/**
 * プロジェクトの連携先の remote（なければ null）。origin か upstream が GitHub でないときに、ほかの GitHub の remote を最後の手段で選んだだけなら sure を false にする
 * （ほかの人の fork や写しのことがあり、その古いブランチを既定のブランチとして比べると、マージ済みかを取り違える）
 */
export async function linkedRemoteOf(repo: string, chosen: string | null): Promise<LinkedRemote | null> {
  const [{ remotes, ghDefault }, all] = await Promise.all([readGitHubRemotes(repo), listRemotes(repo)]);
  const name = pickGitHubRemote(remotes, ghDefault, chosen)?.name ?? null;
  const usual = ["origin", "upstream"];
  if (name === null) return null;
  return { name, sure: name === chosen || name === ghDefault || usual.includes(name) || !all.some((r) => usual.includes(r)) };
}

/** プロジェクトの連携先（git の remote を読んで決める） */
export async function resolveGitHubTarget(repo: string, chosen: string | null): Promise<GitHubTarget | null> {
  const { remotes, ghDefault } = await readGitHubRemotes(repo);
  return pickGitHubTarget(remotes, ghDefault, chosen);
}

/**
 * git remote -v の出力から、リモートごとのプッシュ先のリポジトリ（「持ち主/名前」）を読む（純粋な関数）。ブランチが実際に届くのはプッシュする側の URL
 * （remote.<名前>.pushurl や url.….pushInsteadOf で、取ってくる側と違うことがある）。SSH の別名のホストは、取ってくる側が GitHub で「持ち主/名前」が同じときだけ同じものとみなす。
 * 1 つのリモートに違うプッシュ先が 2 つ以上あれば、どちらの PR か決められないので入れない。
 * trustAliases は、連携先を読めない（取ってくる側も別名の）ときに、別名か、名前から GitHub と分かるホストの URL の「持ち主/名前」をそのまま読む
 */
export function parsePushRepos(out: string, { trustAliases = false }: { trustAliases?: boolean } = {}): Map<string, string> {
  const fetched = new Map(parseGitHubRemotes(out).map((r) => [r.name, r.repo]));
  const repos = new Map<string, string | null>();
  for (const line of out.split("\n")) {
    const m = /^(\S+)\t(\S+) \(push\)$/.exec(line.trim());
    if (!m) continue;
    const [, name, url] = m;
    const repo = parseGitHubUrl(url)?.repo ?? (trustAliases ? (repoOnAlias(url) ?? repoOnLikelyHost(url)) : aliasedRepo(url, fetched.get(name)));
    if (repo === null) continue;
    const before = repos.get(name);
    repos.set(name, before === undefined || (before !== null && sameText(before, repo)) ? repo : null);
  }
  return new Map([...repos].filter((entry): entry is [string, string] => entry[1] !== null));
}

/** SSH の別名のホストの URL が指すリポジトリ（fetched = 同じリモートの取ってくる側。食い違えば null） */
function aliasedRepo(url: string, fetched: string | undefined): string | null {
  const repo = repoOnAlias(url);
  return repo !== null && fetched !== undefined && sameText(repo, fetched) ? fetched : null;
}

/** SSH の別名のホストの URL にある「持ち主/名前」（別名でなければ null） */
function repoOnAlias(url: string): string | null {
  const parsed = parseRemoteUrl(url);
  return parsed && !/^https?:/i.test(url) && isSshAliasHost(parsed.host) ? `${parsed.owner}/${parsed.name}` : null;
}

/** 名前から GitHub と分かるホストの URL にある「持ち主/名前」（ほかのサービスかもしれなければ null） */
function repoOnLikelyHost(url: string): string | null {
  const parsed = parseRemoteUrl(url);
  return parsed && looksLikeGitHubHost(parsed.host) ? `${parsed.owner}/${parsed.name}` : null;
}

/** ブランチの PR の head を引く関数（remote = そのブランチを置くリモート。省くか null なら、手元のブランチの追いかけ先から決める。決められなければ null。Git が失敗したら投げる） */
export async function prHeadReader(repo: string, target: GitHubTarget | null): Promise<(branch: string, remote?: string | null) => Promise<PrHead | null>> {
  const [pushed, names] = await Promise.all([git(repo).run(["remote", "-v"]).then((out) => parsePushRepos(out, { trustAliases: target === null })), listRemotes(repo)]);
  // 連携先を読めなくても、リモートが 1 つだけなら、gh が選ぶのもプッシュ先もそれ
  const headIn = (to: string | undefined): PrHead | null => {
    if (target === null && names.length === 1) return { fork: null };
    if (to === undefined) return null;
    return target === null ? { owner: ownerOf(to) } : prHeadOf(target.repo, to);
  };
  return async (branch, remote = null) => {
    const name = remote ?? headRemoteOf(branch, await branchTrackingOf(repo, branch), names);
    return name === null ? null : headIn(pushed.get(name));
  };
}

/** 手元のブランチごとの、PR の head（同じ名前のブランチを置くリモートの、プッシュ先のリポジトリ。決められないものは入れない。Git が失敗したら投げる） */
export async function readPrHeads(repo: string, target: GitHubTarget | null, branches: readonly string[]): Promise<Map<string, PrHead>> {
  const headOf = await prHeadReader(repo, target);
  const heads = new Map<string, PrHead>();
  for (const branch of branches) {
    const head = await headOf(branch);
    if (head !== null) heads.set(branch, head);
  }
  return heads;
}

/** 手元のブランチの PR を見る・作るときの連携先（プッシュ先を決められないときに連携先とみなすと、ほかの人の同じ名前のブランチの PR を取り違えるので、head は null のまま返す） */
export async function resolveBranchTarget(repo: string, chosen: string | null, branch: string): Promise<BranchTarget> {
  const target = await resolveGitHubTarget(repo, chosen);
  return { target, head: (await readPrHeads(repo, target, [branch])).get(branch) ?? null };
}
