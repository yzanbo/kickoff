// GitHub 側のブランチを消してよいかを決めるための事実を聞く（消してよいかを決めるのは @shared/worktrees/remoteBranch の remoteVerdict）。
// 聞けなかったものは「ない」とせず理由で返す。消すのはプッシュ用の URL に届くので、確かめる相手も取ってくる URL でなくプッシュ用の URL で決める
import { errorMessage } from "@shared/foundation/errors";
import type { GitHubRemote } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import type { Asked, RemoteBranchTarget } from "@shared/worktrees/remoteBranch";
import type { RemoteBranchAnswer, RemoteBranchPort } from "@/features/worktrees/core/index";
import { git, literalUrl } from "@/foundation/core/workplace/git";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { shaOf } from "@/foundation/core/workplace/reads";
import type { GitHubApi } from "./ghApi";
import { remoteBranchQuery } from "./queries";
import { parseGitHubUrl, type GitHubTarget } from "./target";

/** 手元にないときに取り寄せる、マージ済みの PR の数（新しい順。同じ名前で何度も出した PR を全部は取り寄せない） */
const FETCHED_HEADS = 3;

interface PullPage {
  pageInfo: { hasNextPage: boolean };
  nodes: { number: number; headRefOid: string; headRepository: { nameWithOwner: string } | null }[];
}
interface PullsOf {
  nameWithOwner: string;
  open: PullPage;
  merged: PullPage;
}
/** ブランチに付いている規則（保護がなければ branchProtectionRule と refUpdateRule は null。rules は規則がなくても空の一覧で、null は読めなかったとき） */
interface RefRules {
  branchProtectionRule: { allowsDeletions: boolean; lockBranch: boolean } | null;
  refUpdateRule: { allowsDeletions: boolean } | null;
  rules: { pageInfo: { hasNextPage: boolean }; nodes: { type: string }[] } | null;
}
interface BranchAnswer {
  home: (PullsOf & { isFork: boolean; parent: PullsOf | null; defaultBranchRef: { name: string } | null; ref: RefRules | null; base: { nodes: { number: number }[] } }) | null;
  linked?: PullsOf | null;
}

interface MergedPull {
  repo: string;
  number: number;
  head: string;
}

type BranchHome = { host: string; name: string; url: string };

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const failed = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** 聞いた答えか、聞けなかった理由（signal の時間切れも。投げない） */
async function ask<T>(signal: AbortSignal, run: () => Promise<T>): Promise<Asked<T>> {
  const late = failed("時間内に答えがありませんでした");
  if (signal.aborted) return late;
  const stop = new AbortController();
  const timedOut = new Promise<Asked<T>>((resolve) => signal.addEventListener("abort", () => resolve(late), { once: true, signal: stop.signal }));
  const answer = run().then((value): Asked<T> => ({ ok: true, value }), (e: unknown) => failed(errorMessage(e)));
  return Promise.race([answer, timedOut]).finally(() => stop.abort());
}

const map = <T, U>(asked: Asked<T>, pick: (value: T) => Asked<U>): Asked<U> => (asked.ok ? pick(asked.value) : asked);

/** ルールセットのうち、消せなくなる規則（消すことを禁じる・読むだけにする） */
const BLOCKING_RULES = ["DELETION", "LOCK_BRANCH"];

/**
 * 消すことを禁じる保護（読むだけのロックも）が付いているか。コミットの確かめだけの規則など、消すことに関わらないものは数えない。
 * ブランチがあるのに規則を読めなければ、「付いていない」とせず確かめられないとする。
 * branchProtectionRule は管理者にしか見えず、refUpdateRule にはロックの項目がない。管理者でなければ、ロックと「削除を許す」が両方付いたブランチは見分けられない（消す命令を GitHub が断るのに任せる）
 */
function deletionBlocked(ref: RefRules | null, tip: string | null): Asked<boolean> {
  if (!ref) return tip === null ? { ok: true, value: false } : failed("ブランチの保護を読めませんでした");
  const { branchProtectionRule: protection, refUpdateRule: update, rules } = ref;
  const blocked = protection?.allowsDeletions === false || protection?.lockBranch === true || update?.allowsDeletions === false || Boolean(rules?.nodes.some((rule) => BLOCKING_RULES.includes(rule.type)));
  if (blocked) return { ok: true, value: true };
  if (!rules) return failed("ブランチの保護を読めませんでした");
  if (rules.pageInfo.hasNextPage) return failed("ブランチの規則が多すぎて、全部は調べられません");
  return { ok: true, value: false };
}

/** 出どころのリポジトリごとの PR を 1 つにまとめる（home から出したものだけ = ほかの fork からの同じ名前は除く）。続きのページがあれば、全部は見ていないので「聞けなかった」 */
function pullsFrom(home: string, sources: PullsOf[], pick: "open" | "merged"): Asked<MergedPull[]> {
  if (sources.some((s) => s[pick].pageInfo.hasNextPage)) return failed("同じ名前のブランチの PR が多すぎて、全部は調べられません");
  const own = sources.flatMap((s) => s[pick].nodes.filter((pr) => pr.headRepository && sameName(pr.headRepository.nameWithOwner, home)).map((pr) => ({ repo: s.nameWithOwner, number: pr.number, head: pr.headRefOid })));
  return { ok: true, value: own };
}

/** PR を見るリポジトリ（消すブランチのあるリポジトリ・fork の元・プロジェクトの連携先。重ねない）。fork の元が見えなければ、そこへ出した PR が分からない */
function pullSources(answer: BranchAnswer): Asked<PullsOf[]> {
  const { home, linked } = answer;
  if (!home || linked === null) return failed("GitHub のリポジトリが見つからないか、このアカウントには見えません");
  if (home.isFork && !home.parent) return failed("fork の元のリポジトリが見えません");
  const all = [home, home.parent, linked].filter((s): s is PullsOf => Boolean(s));
  return { ok: true, value: all.filter((s, i) => all.findIndex((other) => sameName(other.nameWithOwner, s.nameWithOwner)) === i) };
}

export interface RemoteBranchCheckDeps {
  /** GitHub に聞く関数（repo は失敗の文に使う） */
  apiOf(repo: string, host: string): Pick<GitHubApi, "graphql">;
  /** リモートとやりとりする git（プロジェクトのアカウントで） */
  remoteGit: RemoteGit;
  /** GitHub のリモートの一覧 */
  remotes(repo: string): Promise<GitHubRemote[]>;
  /** プロジェクトの連携先（PR のあるリポジトリ） */
  linked(project: Project): Promise<GitHubTarget | null>;
}

/** 消すブランチのあるリポジトリ（プッシュ用の URL から） */
async function homeOf(repo: string, remote: string): Promise<BranchHome> {
  const urls = await git(repo).lines(["remote", "get-url", "--push", "--all", remote]);
  if (urls.length !== 1) throw new Error(`「${remote}」のプッシュ用の URL が ${urls.length} つあります`);
  const parsed = parseGitHubUrl(urls[0]);
  if (!parsed) throw new Error(`「${remote}」の送り先が、GitHub のどのリポジトリか分かりません`);
  return { host: parsed.host, name: parsed.repo, url: urls[0] };
}

/** ブランチの先（なければ null。つながらなければ投げる）。完全な名前で聞き、末尾だけが同じ参照（refs/x/refs/heads/feat）を除く */
async function tipAt(net: ReturnType<RemoteGit>, url: string, branch: string): Promise<string | null> {
  const ref = `refs/heads/${branch}`;
  const row = (await net.lines([...literalUrl(url), "ls-remote", url, ref])).map((line) => line.split("\t")).find(([, name]) => name === ref);
  return row?.[0] ?? null;
}

/**
 * マージ済みの PR の最後のコミットのうち、手元で読めるもの（なければ新しいものだけ取り寄せる。参照も FETCH_HEAD も残さない）。
 * 失うコミットを数えるときに使うだけなので、取り寄せられなくても失敗にしない
 */
async function headsHere(repo: string, net: ReturnType<RemoteGit>, urlOf: (name: string) => string | undefined, merged: MergedPull[], signal: AbortSignal): Promise<string[]> {
  const here = async (pr: MergedPull) => (await shaOf(repo, `${pr.head}^{commit}`)) !== null;
  const newest = [...merged].sort((a, b) => b.number - a.number).slice(0, FETCHED_HEADS);
  for (const pr of newest) {
    const url = urlOf(pr.repo);
    if (!url || signal.aborted || (await here(pr))) continue;
    await ask(signal, () => net.run([...literalUrl(url), "fetch", "-q", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--no-auto-maintenance", url, `refs/pull/${pr.number}/head`]));
  }
  const found = await Promise.all(merged.map(here));
  return [...new Set(merged.filter((_, i) => found[i]).map((pr) => pr.head))];
}

export function createRemoteBranchCheck(deps: RemoteBranchCheckDeps): RemoteBranchPort["check"] {
  return async (project: Project, { remote, branch }: RemoteBranchTarget, signal: AbortSignal): Promise<RemoteBranchAnswer> => {
    const repo = project.repo_path;
    const net = deps.remoteGit(repo);
    const [remotes, home] = await Promise.all([deps.remotes(repo), ask(signal, () => homeOf(repo, remote))]);
    if (!home.ok) {
      return { facts: { has_github: remotes.length > 0, repo: home, tip: home, default_branch: home, protected: home, base_of: home, open: home, merged: home }, merged_heads: [] };
    }
    const { host, name, url } = home.value;
    const [tip, answer] = await Promise.all([
      ask(signal, () => tipAt(net, url, branch)),
      ask(signal, async () => {
        const linked = await deps.linked(project);
        // PR はホストをまたげないので、別のホストの連携先は見ない
        const other = linked && linked.host === host && !sameName(linked.repo, name) ? linked.repo : null;
        const [owner = "", repoName = ""] = name.split("/");
        const [linkedOwner = "", linkedName = ""] = other?.split("/") ?? [];
        return deps.apiOf(name, host).graphql<BranchAnswer>(remoteBranchQuery(other !== null), { owner, name: repoName, branch, ref: `refs/heads/${branch}`, ...(other ? { linkedOwner, linkedName } : {}) });
      }),
    ]);
    const found = map(answer, ({ home: h }) => (h ? { ok: true, value: h } : failed("GitHub のリポジトリが見つからないか、このアカウントには見えません")));
    const sources = map(answer, pullSources);
    // 名前を変えたリポジトリでも合うように、URL の名前でなく GitHub の答えの名前と比べる
    const pulls = (pick: "open" | "merged") => map(found, (h) => map(sources, (list) => pullsFrom(h.nameWithOwner, list, pick)));
    const [open, merged] = [pulls("open"), pulls("merged")];
    const urlOf = (wanted: string) => (found.ok && sameName(wanted, found.value.nameWithOwner) ? url : remotes.find((r) => r.host === host && sameName(r.repo, wanted))?.url);
    return {
      facts: {
        has_github: true,
        repo: { ok: true, value: { host, name } },
        tip,
        default_branch: map(found, (h) => ({ ok: true, value: h.defaultBranchRef?.name ?? null })),
        protected: map(found, (h) => map(tip, (sha) => deletionBlocked(h.ref, sha))),
        base_of: map(found, (h) => ({ ok: true, value: h.base.nodes.map((pr) => pr.number) })),
        open: map(open, (list) => ({ ok: true, value: list.map((pr) => pr.number) })),
        merged: map(merged, (list) => ({ ok: true, value: list.map(({ number, head }) => ({ number, head })) })),
      },
      merged_heads: merged.ok ? await headsHere(repo, net, urlOf, merged.value, signal) : [],
    };
  };
}
