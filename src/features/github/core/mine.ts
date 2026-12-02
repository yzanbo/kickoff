// 全 GitHub の「自分に関わるもの」: Kickoff のプロジェクトの連携先のリポジトリの中から、自分に関わる（その種類の mineFiltersFor のどれか）開いている issue・PR を集める。
// GitHub 全体からは集めない（Kickoff の外のものは GitHub の通知に任せる）。プロジェクトごとに選んだアカウントで聞き（@me はそのアカウント）、
// 同じアカウント・ホストのリポジトリは 1 回の検索にまとめる（文が長ければ githubMineQueries が分ける）。中身は DB にもメモリにも持たない（開いている間の取り直しは画面が 1 分ごと）
import type { GitHubKind } from "@shared/chat/types";
import type { GitHubMineFailure, GitHubMineItem, GitHubMinePage } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import { githubMineQueries } from "@shared/github/searchQuery";
import { errorMessage } from "@shared/foundation/errors";
import { limiter } from "@/foundation/core/system/limiter";
import { runAsGitHubAccount } from "./account";
import { ghApi, type GitHubApi } from "./ghApi";
import { nextCursor, toItem } from "./normalize";
import { MINE_SEARCH_QUERY } from "./queries";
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

interface SearchAnswer {
  search: { pageInfo: unknown; nodes: unknown[] | null };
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
      const answers = await runAsGitHubAccount(group.account, () =>
        Promise.all(githubMineQueries(group.repos, kind).map((q) => api.graphql<SearchAnswer>(MINE_SEARCH_QUERY, { q, first: MINE_PAGE_SIZE }))),
      );
      const items = answers.flatMap((a) =>
        (a.search.nodes ?? []).flatMap((raw) => {
          const item = toItem(raw);
          const repo = (raw as { repository?: { nameWithOwner?: unknown } } | null)?.repository?.nameWithOwner;
          const projectId = typeof repo === "string" ? group.owners.get(repo.toLowerCase()) : undefined;
          return item && typeof repo === "string" && projectId !== undefined ? [{ project_id: projectId, repo, item }] : [];
        }),
      );
      return { items, truncated: answers.some((a) => nextCursor(a.search) !== null), failure: null };
    } catch (e) {
      return { items: [], truncated: false, failure: { project_ids: group.projectIds, message: errorMessage(e) } };
    }
  }
}
