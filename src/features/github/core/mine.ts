// 全 GitHub の「自分に関わるもの」: Kickoff のプロジェクトの連携先のリポジトリの中から、自分に関わる（その種類の mineFiltersFor のどれか）開いている issue・PR を集める。
// GitHub 全体からは集めない（Kickoff の外のものは GitHub の通知に任せる）。プロジェクトごとに選んだアカウントで聞き（@me はそのアカウント）、
// 同じアカウント・ホストのリポジトリは 1 回の検索にまとめる（文が長ければ githubMineQueries が分ける）。行ごとの役割（レビュー依頼・担当・作成・メンション）も同じ 1 回の頼みで決める。
// 中身は DB にもメモリにも持たない（開いている間の取り直しは画面が 1 分ごと）
import type { GitHubKind } from "@shared/chat/types";
import { GITHUB_MINE_FILTERS, type GitHubItem, type GitHubMineFailure, type GitHubMineFilter, type GitHubMineItem, type GitHubMinePage } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import { githubMineQueries, mineFiltersFor } from "@shared/github/searchQuery";
import { errorMessage } from "@shared/foundation/errors";
import { limiter } from "@/foundation/core/system/limiter";
import { runAsGitHubAccount } from "./account";
import { ghApi, type GitHubApi } from "./ghApi";
import { nextCursor, toItem } from "./normalize";
import { mineSearchQuery } from "./queries";
import { resolveGitHubTarget, type GitHubTarget } from "./target";

/** 1 回の検索で読む件数（GitHub の上限。続きは読まず、超えたら truncated） */
const MINE_PAGE_SIZE = 100;
/** 連携先を調べる（プロジェクトごとに git を流す）のを同時に流す数（全部のプロジェクトを 1 分ごとに調べるので、一度に起こさない） */
const RESOLVE_PARALLEL = 4;

/** 同じアカウント・ホストで聞くまとまり（repos は大文字・小文字を区別せずに重ねない。owners はリポジトリ（小文字）→ その連携先の最初のプロジェクト） */
export interface MineGroup {
  account: string | null;
  host: string;
  repos: string[];
  owners: Map<string, number>;
  projectIds: number[];
}

/** プロジェクトとその連携先 → 聞くまとまり（まとまりもリポジトリも渡した順。純粋な関数） */
export function mineGroups(linked: readonly { project: Pick<Project, "id" | "github_account">; target: Pick<GitHubTarget, "host" | "repo"> }[]): MineGroup[] {
  const groups = new Map<string, MineGroup>();
  for (const { project, target } of linked) {
    const key = `${project.github_account ?? ""}\n${target.host.toLowerCase()}`;
    const group = groups.get(key) ?? { account: project.github_account, host: target.host, repos: [], owners: new Map<string, number>(), projectIds: [] };
    groups.set(key, group);
    group.projectIds.push(project.id);
    const repo = target.repo.toLowerCase();
    if (group.owners.has(repo)) continue;
    group.owners.set(repo, project.id);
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

interface GroupResult {
  items: GitHubMineItem[];
  truncated: boolean;
  failure: GitHubMineFailure | null;
}

export class GitHubMineSearch {
  /** 連携先を調べる口（頼みが重なっても、同時に流す数はこの 1 つの口で絞る） */
  private readonly run = limiter(RESOLVE_PARALLEL);

  constructor(private readonly opts: MineSearchOptions = {}) {}

  /** projects の並びはサイドバーの順（同じリポジトリのプロジェクトがいくつもあれば先のものにする）。連携先のないプロジェクトは聞かない（その欄が理由を出す） */
  async search(projects: readonly Project[], kind: GitHubKind): Promise<GitHubMinePage> {
    const resolve = this.opts.resolveTarget ?? resolveGitHubTarget;
    const targets = await Promise.all(projects.map((p) => this.run(() => resolve(p.repo_path, p.github_remote)).catch(() => null)));
    const linked = projects.flatMap((project, i) => {
      const target = targets[i];
      return target ? [{ project, target }] : [];
    });
    const results = await Promise.all(mineGroups(linked).map((group) => this.searchGroup(group, kind)));
    // アカウントが違っても同じリポジトリは同じものが当たりうるので、URL で重ねない（先のまとまりのもの）
    const seen = new Set<string>();
    const items = results
      .flatMap((r) => r.items)
      .filter((e) => {
        if (seen.has(e.item.url)) return false;
        seen.add(e.item.url);
        return true;
      })
      .sort((a, b) => b.item.updated_at.localeCompare(a.item.updated_at));
    return {
      items,
      truncated: results.some((r) => r.truncated),
      failures: results.flatMap((r) => (r.failure ? [r.failure] : [])),
      fetched_at: new Date((this.opts.now ?? Date.now)()).toISOString(),
    };
  }

  /** まとまり 1 つ（そのアカウントで、分けた文をまとめて聞く。聞けなければ、まとまりのプロジェクトと理由を返して、ほかのまとまりは出す） */
  private async searchGroup(group: MineGroup, kind: GitHubKind): Promise<GroupResult> {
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
          const projectId = typeof repo === "string" ? group.owners.get(repo.toLowerCase()) : undefined;
          return item && typeof repo === "string" && projectId !== undefined ? [{ project_id: projectId, repo, item, roles: mineRolesOf(kind, item, viewer, searched) }] : [];
        });
      });
      return { items, truncated: answers.some((a) => nextCursor(a.search) !== null), failure: null };
    } catch (e) {
      return { items: [], truncated: false, failure: { project_ids: group.projectIds, message: errorMessage(e) } };
    }
  }
}
