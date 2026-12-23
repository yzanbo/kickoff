// GitHub と CI の機能のコアの入口（ほかの機能はここだけを読む）
import type { GitHubAccount, ProjectGitHub } from "@shared/git/types";
import type { GitHubItemLookup, GitHubNumberRef } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { RemoteBranchPort, WorktreesApi } from "@/features/worktrees/core/index";
import type { GitApi } from "@/features/git/core/index";
import type { NotificationsApi } from "@/features/notifications/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import { BasePulls } from "./basePulls";
import { CiService } from "./ci";
import { askMergedPullRequest, type MergedPullRequest } from "./pulls";
import { runAsGitHubAccount } from "./account";
import { ghApi } from "./ghApi";
import { createRemoteBranchCheck } from "./remoteBranchCheck";
import { lookupGitHubItems } from "./itemLookup";
import { githubEnvForGit, listGitHubAccounts } from "./gh";
import { autoGitHubRemote, linkedRemoteName, pickGitHubTarget, readGitHubRemotes, resolveGitHubTarget } from "./target";
import { WorktreePrWatch } from "./prWatch";
import { PrNoticeCleanup } from "./prCleanup";
import { GitHubService } from "./service";
import { GitHubMineSearch } from "./mine";
import { ciRoutes } from "./routes/ci";
import { githubRoutes } from "./routes/github";
import { worktreePrRoutes } from "./routes/worktreePrs";
import { prRoutes } from "./routes/pulls";
import { mineRoutes } from "./routes/mine";
import { paletteRoutes } from "./routes/palette";
import { ciRunAiItems, githubItemAiItems } from "./paletteItems";
import { createGitHubStores } from "./db/stores";

export type { WorktreePrWatch } from "./prWatch";

/** 1 つ目の引数の型（サービスの選択肢） */
type OptionsOf<C extends abstract new (...args: never[]) => unknown> = NonNullable<ConstructorParameters<C>[0]>;

export interface GitHubEnv {
  /** GitHub に聞く関数・連携先（テストは偽物） */
  service: Omit<OptionsOf<typeof GitHubService>, "createWorktree">;
  ci: NonNullable<ConstructorParameters<typeof CiService>[1]>;
  prWatch: Pick<OptionsOf<typeof WorktreePrWatch>, "resolveTarget" | "listPullRequests">;
  /** gh に入っている GitHub のアカウント（設定の「GitHub」。省けば gh auth status） */
  accounts?: () => Promise<GitHubAccount[]>;
  /** ブランチのマージ済みの PR（ワークツリーの後始末の「取り込み済みか」。テストは偽物。省けば gh に聞く） */
  mergedPr?: (project: Project, branch: string) => Promise<MergedPullRequest | null>;
  /** GitHub 側のブランチを消してよいかの材料（テストは偽物。省けば GitHub に聞く） */
  remoteBranch?: RemoteBranchPort["check"];
}

export { createGitHubStores } from "./db/stores";

export interface GitHubApi {
  /** ワークツリーの PR の見張り（マージ・マージせずに閉じたことの知らせ） */
  prWatch: WorktreePrWatch;
  /**
   * リポジトリと番号で PR・Issue の要約を聞く（タスクの GitHub 紐づけ。連携先でないリポジトリも。プロジェクトで選んだアカウントで。
   * 失敗は投げない。並びは refs の順。覚えない）
   */
  lookupItems: (project: Pick<Project, "github_account">, refs: readonly GitHubNumberRef[]) => Promise<GitHubItemLookup[]>;
  /** プロジェクトの連携先（GitHub の画面が開くリポジトリ。git の remote から決め、gh は呼ばない。なければ null） */
  linkedRepo: (project: Pick<Project, "repo_path" | "github_remote">) => Promise<{ host: string; repo: string } | null>;
}

/** 変えたら PR の見張りを聞き直すプロジェクトの項目 */
const PR_WATCH_KEYS: ReadonlySet<string> = new Set(["github_account", "github_remote", "pr_watch", "ci_watch", "archived"]);

/** GitHub の画面と CI の結果（GitHub Actions）・ワークツリーの PR の知らせ（見張りは待ち受けのあとに始める） */
export function createGitHub(
  k: Kernel,
  deps: {
    git: Pick<GitApi, "status" | "publishBranch" | "withRepoLock">;
    worktrees: WorktreesApi;
    projects: ProjectsApi;
    chat: Pick<ChatApi, "store" | "addTurnContributor" | "runner" | "chatRemover">;
    notifications: Pick<NotificationsApi, "announce">;
    /** Kickoff の中を探して開く AI のツール（下の palette。PR・Issue と CI の実行を引くものを登録する） */
    palette: Pick<PaletteApi<Project>, "addAiItems">;
  },
  env: GitHubEnv,
): CoreFeature<GitHubApi> {
  const { bus } = k;
  const stores = createGitHubStores(k.db);
  const store = { ...stores, projects: deps.chat.store.projects, chats: deps.chat.store.chats, groups: deps.chat.store.groups };
  // プロジェクトの頼み（ルート）の中の gh・git は、そのプロジェクトで選んだ GitHub のアカウントで動かす
  k.workplace.projectScopes.add((project, run) => runAsGitHubAccount(project.github_account, run));
  // remote に触る git（Kernel.workplace.git）に、そのプロジェクトのアカウントのトークンを足す（取れなくても手元の操作は止めない）
  k.workplace.gitEnv.register(() => githubEnvForGit());
  // Copilot の使用状況は gh で有効なアカウントのトークンで読む（ai は github より下なので、ここから渡す）
  // チャットの AI が動かす gh・git も、そのプロジェクトで選んだ GitHub のアカウントにする（環境変数 order 20。gh にそのアカウントがなければ、gh で有効なもののまま）
  deps.chat.addTurnContributor({
    name: "github",
    order: 20,
    contribute: async ({ project }) => (project.github_account ? { env: await runAsGitHubAccount(project.github_account, githubEnvForGit) } : null),
  });
  // PR のブランチのワークツリーを作ったら、実行環境を整える
  const github = new GitHubService({ ...env.service, createWorktree: deps.worktrees.create }, k.workplace.git);
  const ci = new CiService(github, env.ci);
  // AI の画面を開くツールに、「GitHub」の PR・Issue と「CI」の実行を渡す（画面と同じ連携先で引く）
  deps.palette.addAiItems(githubItemAiItems({ github }));
  deps.palette.addAiItems(ciRunAiItems({ ci }));
  // 全 GitHub の「自分に関わるもの」（連携先・GitHub に聞く関数は GitHub の画面と同じ）
  const mine = new GitHubMineSearch(env.service);
  // ワークツリーの PR の見張り（GitHub でマージされた・閉じられたことを、5 分ごととウィンドウに戻ったときに確かめる）。
  // CI の失敗の見張りも相乗りする（ワークツリーのないプロジェクトでも。落ちたら SSE の ci_failed）
  const githubRemotes = env.service.remotes ?? (async (repo: string) => (await readGitHubRemotes(repo)).remotes);
  const basePulls = new BasePulls({ bases: deps.worktrees.bases, remoteGit: k.workplace.git, withRepoLock: deps.git.withRepoLock, remotes: githubRemotes });
  deps.worktrees.useLinkedRemote((project) => linkedRemoteName(project.repo_path, project.github_remote));
  const prWatch = new WorktreePrWatch({
    store,
    publish: (e) => bus.publish(e),
    clock: k.clock,
    listWorktrees,
    ...env.prWatch,
    alsoCheck: async (project) => {
      for (const failure of await ci.watch(project, stores)) bus.publish({ type: "ci_failed", failure });
    },
    onPullRequests: (project, target, prs) => basePulls.follow(project, target, prs),
  });
  // ワークツリーを消した・戻したら、その PR の知らせ・印を作り直す（GitHub には聞き直さない）
  deps.worktrees.onChanged(() => prWatch.recomputeAll());
  // ワークツリーの中でブランチを切り替えたときも（ターミナルからでも）
  const stopFollowing = bus.subscribe((e) => void (e.type === "worktrees_changed" && prWatch.branchesChanged(e.project_id)));
  // 消している間は、その知らせを「片付け中」にする
  deps.worktrees.onRemoving((e) => prWatch.setCleaning(e.project_id, e.path, e.removing));
  // スマホで選んだ片付け（コアが進め、結果はこの Mac の通知とスマホのプッシュで知らせる）
  const cleanup = new PrNoticeCleanup({ store, prWatch, worktrees: deps.worktrees, chat: deps.chat, announce: (notice) => deps.notifications.announce(notice) });
  // ワークツリーの後始末の「取り込み済みか」に、マージ済みの PR を足す（PR の最後のコミットが手元の先と同じか祖先なら取り込み済み）
  deps.worktrees.mergeChecks.register({ mergedPull: env.mergedPr ?? askMergedPullRequest });
  // GitHub 側のブランチを消してよいかの材料（連携先・リモートの一覧は GitHub の画面と同じもの）
  const resolveTarget = env.service.resolveTarget ?? resolveGitHubTarget;
  const askRemoteBranch = createRemoteBranchCheck({
    apiOf: env.service.api ?? ghApi,
    remoteGit: k.workplace.git,
    remotes: githubRemotes,
    linked: (project) => resolveTarget(project.repo_path, project.github_remote),
  });
  deps.worktrees.remoteBranches.provide({ check: env.remoteBranch ?? askRemoteBranch });
  // プロジェクトの GitHub の連携・アーカイブを変えたら、ワークツリーの PR の見張りをそのプロジェクトだけ聞き直す（待たない）
  deps.projects.afterUpdate((project, changed) => {
    if (changed.some((key) => PR_WATCH_KEYS.has(key))) void prWatch.checkProject(project.id);
  });
  // 設定の「GitHub」: gh に入っているアカウント・GitHub の remote・自動で選ぶ remote・いまの連携先
  const accounts = env.accounts ?? listGitHubAccounts;
  const projectGitHub = async (project: Project): Promise<ProjectGitHub> => {
    const [list, { remotes, ghDefault }] = await Promise.all([accounts(), readGitHubRemotes(project.repo_path)]);
    const auto = autoGitHubRemote(remotes, ghDefault);
    const target = pickGitHubTarget(remotes, ghDefault, project.github_remote);
    return { accounts: list, remotes, auto_remote: auto?.name ?? null, repo: target?.repo ?? null, host: target?.host ?? null };
  };
  return {
    name: "github",
    api: {
      prWatch,
      lookupItems: (project, refs) => lookupGitHubItems(project.github_account, refs, env.service.api ?? ghApi),
      async linkedRepo(project) {
        const target = await resolveTarget(project.repo_path, project.github_remote).catch(() => null);
        return target ? { host: target.host, repo: target.repo } : null;
      },
    },
    routes: [
      prRoutes({ store, git: deps.git, projectParam: deps.projects.param }),
      mineRoutes({ store, mine }),
      paletteRoutes({ github, ci, projectParam: deps.projects.param }),
      worktreePrRoutes({ store, prWatch, cleanup, projectParam: deps.projects.param }),
      {
        legacy: (app) => {
          githubRoutes(app, { store, github, prWatch, projectGitHub });
          ciRoutes(app, { store, ci });
        },
      },
    ],
    start: () => prWatch.start(),
    stop: () => {
      stopFollowing();
      prWatch.stop();
    },
  };
}
