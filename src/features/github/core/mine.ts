// 全 GitHub のいちばん上の欄: issue・PR は「自分に関わるもの」、CI は「失敗している実行」。どちらも Kickoff のプロジェクトの連携先のリポジトリの中だけから集める
// （GitHub 全体からは集めない。Kickoff の外のものは GitHub の通知に任せる）。プロジェクトごとに選んだアカウントで聞く（@me はそのアカウント）。
// 「自分に関わるもの」は、自分に関わる（その種類の mineFiltersFor のどれか）開いている issue・PR。同じアカウント・ホストのリポジトリは 1 回の検索にまとめ
// （文が長ければ githubMineQueries が分ける）、行ごとの役割（レビュー依頼・担当・作成・メンション）も同じ 1 回の頼みで決める。中身は DB にもメモリにも持たない。
// 「失敗している実行」はリポジトリごとに聞き、ETag で聞き直すために実行の一覧を少しの間覚える。開いている間の取り直しは、どちらも画面が 1 分ごと
import type { GitHubKind } from "@shared/chat/types";
import { GITHUB_MINE_FILTERS, type CiFailingPage, type CiFailingRun, type GitHubItem, type GitHubMineFailure, type GitHubMineFilter, type GitHubMineItem, type GitHubMinePage } from "@shared/github/types";
import type { CiRun } from "@shared/github/ciTypes";
import type { Project } from "@shared/projects/types";
import { githubMineQueries, mineFiltersFor } from "@shared/github/searchQuery";
import { errorMessage } from "@shared/foundation/errors";
import { limiter } from "@/foundation/core/system/limiter";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { runAsGitHubAccount } from "./account";
import { failingRuns, toCiRun } from "./ciNormalize";
import { ghApi, type GitHubApi } from "./ghApi";
import { nextCursor, toItem } from "./normalize";
import { mineSearchQuery } from "./queries";
import { resolveGitHubTarget, type GitHubTarget } from "./target";

/** 1 回の検索で読む件数（GitHub の上限。続きは読まず、超えたら truncated） */
const MINE_PAGE_SIZE = 100;
/**
 * 連携先を調べる（プロジェクトごとに git を流す）・リポジトリごとに実行の一覧を聞くのを同時に流す数（全部のプロジェクトを 1 分ごとに調べるので、一度に起こさない。
 * 「自分に関わるもの」と「失敗している実行」で同じ口）
 */
const RESOLVE_PARALLEL = 4;
/** 失敗している実行を探す、リポジトリごとの新しい実行の数（REST の 1 ページの上限。リポジトリごとに 1 回で済ませる） */
const FAILING_RUNS_PAGE = 100;
/** リポジトリごとの実行の一覧を覚える間（ETag で聞き直すため。使っている間は 304 のたびに延ばす） */
const RUNS_KEEP_MS = 10 * 60_000;

/**
 * 同じアカウント・ホストで聞くまとまり（repos は大文字・小文字を区別せずに重ねない。members はリポジトリ（小文字）→ その連携先のプロジェクト（渡した順。
 * 先頭のものの行にする））
 */
export interface MineGroup {
  account: string | null;
  host: string;
  repos: string[];
  members: Map<string, number[]>;
  projectIds: number[];
}

/** プロジェクトとその連携先 → 聞くまとまり（まとまりもリポジトリも渡した順。純粋な関数） */
export function mineGroups(linked: readonly { project: Pick<Project, "id" | "github_account">; target: Pick<GitHubTarget, "host" | "repo"> }[]): MineGroup[] {
  const groups = new Map<string, MineGroup>();
  for (const { project, target } of linked) {
    const key = `${project.github_account ?? ""}\n${target.host.toLowerCase()}`;
    const group = groups.get(key) ?? { account: project.github_account, host: target.host, repos: [], members: new Map<string, number[]>(), projectIds: [] };
    groups.set(key, group);
    group.projectIds.push(project.id);
    const repo = target.repo.toLowerCase();
    const members = group.members.get(repo);
    if (members) {
      members.push(project.id);
      continue;
    }
    group.members.set(repo, [project.id]);
    group.repos.push(target.repo);
  }
  return [...groups.values()];
}

interface MineSearchOptions {
  /** 連携先（テストでは差し替える。GitHubService と同じ） */
  resolveTarget?: (repo: string, chosen: string | null) => Promise<GitHubTarget | null>;
  /** GitHub に聞く口（repo は失敗の文に使う連携先。いくつもまとめて聞くので null） */
  api?: (repo: string | null, host: string) => GitHubApi;
  now?: () => number;
}

/** 答え（役割ごとの別名の検索は、役割の名前のキーに当たるものの URL） */
type SearchAnswer = { viewer?: { login?: unknown } | null; search: { pageInfo: unknown; nodes: unknown[] | null } } & Partial<Record<GitHubMineFilter, { nodes?: ({ url?: unknown } | null)[] | null } | null>>;

/** GitHub のログイン名は大文字・小文字を区別しない */
const sameLogin = (a: string | null | undefined, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * 1 件の自分の役割（並びは GITHUB_MINE_FILTERS。純粋な関数）: 作成・担当は答えの作者・担当と自分のログイン名（viewer）から、
 * レビュー依頼・メンションは別名の検索で当たったか（searched の URL）から決める
 */
function mineRolesOf(kind: GitHubKind, item: GitHubItem, viewer: string | null, searched: ReadonlyMap<GitHubMineFilter, ReadonlySet<string>>): GitHubMineFilter[] {
  const has: Record<GitHubMineFilter, () => boolean> = {
    assigned: () => item.assignees.some((a) => sameLogin(a.login, viewer)),
    created: () => sameLogin(item.author?.login, viewer),
    review_requested: () => !!searched.get("review_requested")?.has(item.url),
    mentioned: () => !!searched.get("mentioned")?.has(item.url),
  };
  return GITHUB_MINE_FILTERS.filter((role) => mineFiltersFor(kind).includes(role) && has[role]());
}

/** 別名の検索で当たったものの URL（役割ごと） */
function searchedUrls(answer: SearchAnswer, roles: readonly GitHubMineFilter[]): Map<GitHubMineFilter, Set<string>> {
  return new Map(roles.map((role) => [role, new Set((answer[role]?.nodes ?? []).flatMap((n) => (typeof n?.url === "string" ? [n.url] : [])))]));
}

/** URL で重ねない（先のもの。アカウントが違っても同じリポジトリは同じものが当たりうるため） */
function firstByUrl<T>(list: readonly T[], urlOf: (x: T) => string): T[] {
  const seen = new Set<string>();
  return list.filter((x) => {
    const url = urlOf(x);
    if (seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

/** まとまり・リポジトリ 1 つの答え（聞けなければ、そのプロジェクトと理由） */
interface PartResult<T> {
  found: T[];
  truncated: boolean;
  failure: GitHubMineFailure | null;
}

/** 覚えたリポジトリの実行（etag を添えて聞き直し、変わっていなければ 304 = 使用量に数えない。total はリポジトリの実行の総数） */
interface KeptRuns {
  etag: string | null;
  runs: CiRun[];
  total: number;
}

export class GitHubMineSearch {
  /** 連携先を調べる・実行の一覧を聞く口（頼みが重なっても、同時に流す数はこの 1 つの口で絞る。中で口を重ねて使わない = 待ち合って止まらないように） */
  private readonly run = limiter(RESOLVE_PARALLEL);
  /** リポジトリごとの実行の一覧（キーはアカウント・ホスト・リポジトリ） */
  private readonly runs = ttlCache<string, KeptRuns>({ ms: RUNS_KEEP_MS, max: 200 });

  constructor(private readonly opts: MineSearchOptions = {}) {}

  /** 連携先のあるプロジェクト（並びは渡した順。連携先のないプロジェクトは聞かない = その欄が理由を出す） */
  private async linked(projects: readonly Project[]) {
    const resolve = this.opts.resolveTarget ?? resolveGitHubTarget;
    const targets = await Promise.all(projects.map((p) => this.run(() => resolve(p.repo_path, p.github_remote)).catch(() => null)));
    return projects.flatMap((project, i) => {
      const target = targets[i];
      return target ? [{ project, target }] : [];
    });
  }

  private fetchedAt(): string {
    return new Date((this.opts.now ?? Date.now)()).toISOString();
  }

  /** 「自分に関わるもの」。projects の並びはサイドバーの順（同じリポジトリのプロジェクトがいくつもあれば先のものにする） */
  async search(projects: readonly Project[], kind: GitHubKind): Promise<GitHubMinePage> {
    const results = await Promise.all(mineGroups(await this.linked(projects)).map((group) => this.searchGroup(group, kind)));
    const items = firstByUrl(
      results.flatMap((r) => r.found),
      (e) => e.item.url,
    ).sort((a, b) => b.item.updated_at.localeCompare(a.item.updated_at));
    return { items, truncated: results.some((r) => r.truncated), failures: results.flatMap((r) => (r.failure ? [r.failure] : [])), fetched_at: this.fetchedAt() };
  }

  /**
   * 「失敗している実行」（CI の上の欄）: 連携先のリポジトリごとに新しい 100 件の実行を 1 回で読み、ワークフローとブランチの組ごとのいちばん新しい実行が
   * 落ちているもの（failingRuns）を、終わったのが新しい順に集める。GitHub Actions にはリポジトリをまたぐ検索がないのでリポジトリごとに 1 回聞くが、
   * 前の ETag を添えて、変わっていなければ 304（使用量に数えない・本文もない）で済ませる。落ちた実行だけを頼む（status=failure）と、そのあと同じ組で
   * 通ったかが分からず、組ごとに聞き直すと回数が組の数だけ増えるので、新しい実行をまとめて読んで決める（100 件より前にしか実行のない組は見ない = truncated）
   */
  async failingRuns(projects: readonly Project[]): Promise<CiFailingPage> {
    const parts = mineGroups(await this.linked(projects)).flatMap((group) => group.repos.map((repo) => this.run(() => this.failingOf(group, repo))));
    const results = await Promise.all(parts);
    const runs = firstByUrl(
      results.flatMap((r) => r.found),
      (e) => e.run.url,
    ).sort((a, b) => b.run.updated_at.localeCompare(a.run.updated_at));
    return { runs, truncated: results.some((r) => r.truncated), failures: results.flatMap((r) => (r.failure ? [r.failure] : [])), fetched_at: this.fetchedAt() };
  }

  /** リポジトリ 1 つの失敗している実行（そのアカウントで聞く。聞けなければ、そのリポジトリのプロジェクトと理由を返して、ほかのリポジトリは出す） */
  private async failingOf(group: MineGroup, repo: string): Promise<PartResult<CiFailingRun>> {
    const members = group.members.get(repo.toLowerCase()) ?? [];
    try {
      const kept = await runAsGitHubAccount(group.account, () => this.recentRuns(group, repo));
      return { found: failingRuns(kept.runs).map((run) => ({ project_id: members[0], repo, run })), truncated: kept.total > kept.runs.length, failure: null };
    } catch (e) {
      return { found: [], truncated: false, failure: { project_ids: members, message: errorMessage(e) } };
    }
  }

  /** リポジトリの新しい実行（覚えた ETag で聞き、変わっていなければ覚えたもの） */
  private async recentRuns(group: MineGroup, repo: string): Promise<KeptRuns> {
    const key = `${group.account ?? ""}\n${group.host.toLowerCase()}\n${repo.toLowerCase()}`;
    const kept = this.runs.get(key);
    const res = await (this.opts.api ?? ghApi)(repo, group.host).rest(`repos/${repo}/actions/runs?per_page=${FAILING_RUNS_PAGE}`, { etag: kept?.etag ?? null });
    if (res.status === 304 && kept) {
      this.runs.set(key, kept);
      return kept;
    }
    const body = res.body as { total_count?: unknown; workflow_runs?: unknown[] } | null;
    const runs = (body?.workflow_runs ?? []).map(toCiRun);
    const fresh = { etag: res.etag, runs, total: typeof body?.total_count === "number" ? body.total_count : runs.length };
    this.runs.set(key, fresh);
    return fresh;
  }

  /** まとまり 1 つ（そのアカウントで、分けた文をまとめて聞く。聞けなければ、まとまりのプロジェクトと理由を返して、ほかのまとまりは出す） */
  private async searchGroup(group: MineGroup, kind: GitHubKind): Promise<PartResult<GitHubMineItem>> {
    const api = (this.opts.api ?? ghApi)(group.repos.length === 1 ? group.repos[0] : null, group.host);
    try {
      const sets = githubMineQueries(group.repos, kind);
      const answers = await runAsGitHubAccount(group.account, () =>
        Promise.all(
          sets.map((set) => {
            const roles = Object.fromEntries(set.roles.map((r) => [r.role, r.q]));
            return api.graphql<SearchAnswer>(mineSearchQuery(set.roles.map((r) => r.role)), { q: set.all, first: MINE_PAGE_SIZE, ...roles });
          }),
        ),
      );
      const items = answers.flatMap((a, i) => {
        const viewer = typeof a.viewer?.login === "string" ? a.viewer.login : null;
        const searched = searchedUrls(a, sets[i].roles.map((r) => r.role));
        return (a.search.nodes ?? []).flatMap((raw) => {
          const item = toItem(raw);
          const repo = (raw as { repository?: { nameWithOwner?: unknown } } | null)?.repository?.nameWithOwner;
          const projectId = typeof repo === "string" ? group.members.get(repo.toLowerCase())?.[0] : undefined;
          return item && typeof repo === "string" && projectId !== undefined ? [{ project_id: projectId, repo, item, roles: mineRolesOf(kind, item, viewer, searched) }] : [];
        });
      });
      return { found: items, truncated: answers.some((a) => nextCursor(a.search) !== null), failure: null };
    } catch (e) {
      return { found: [], truncated: false, failure: { project_ids: group.projectIds, message: errorMessage(e) } };
    }
  }
}
