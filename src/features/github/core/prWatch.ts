// ワークツリーの PR の見張り: ワークツリーのブランチの PR が GitHub でマージされた・マージせずに閉じられたことに気づいて、画面に知らせる。
// 前に「開いている」のを見たかは問わず、いまの状態で決める（Kickoff を閉じている間・この機能を入れる前にマージされたものも、ワークツリーが残っていれば知らせる）
import type { WorktreePrNotice } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { isActiveUserProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { GitHubStores } from "./db/stores";
import type { BranchPullRequest } from "./pulls";
import { runAsGitHubAccount } from "./account";
import { isPrFrom, readPrHeads, resolveGitHubTarget, type GitHubTarget, type PrHead } from "./target";
import { isGitWorkTree } from "@/foundation/core/workplace/reads";
import type { Clock } from "@/foundation/core/clock";
import { createPoller, type Poller } from "@/foundation/core/watch/poller";

/** 見張る間隔（5 分。ほかに、画面のウィンドウに戻ったときも取り直す） */
const PR_WATCH_INTERVAL_MS = 5 * 60_000;
/** ウィンドウに戻ったときの取り直しを、この間はまとめる（ウィンドウを行き来するたびに GitHub に聞かない） */
const REFRESH_MIN_MS = 30_000;

/**
 * ワークツリーと PR の一覧から知らせを作る（純粋な関数）。本体・ブランチのないワークツリーは見ない。
 * ブランチごとにいちばん新しい PR（番号の大きいもの。手元のブランチのプッシュ先 headOf からのものだけ。ほかの fork からの同じ名前の PR は除く。決められなければ見ない）が、
 * マージ済み・閉じたなら知らせる（開いていれば何もしない）
 */
export function noticesFor(
  projectId: number,
  worktrees: GitWorktree[],
  prs: BranchPullRequest[],
  opts: { dismissed: Set<number>; headOf: (branch: string) => PrHead | undefined },
): WorktreePrNotice[] {
  const notices: WorktreePrNotice[] = [];
  for (const w of worktrees) {
    if (w.main || !w.branch) continue;
    const head = opts.headOf(w.branch);
    if (head === undefined) continue;
    const own = (p: BranchPullRequest) => p.branch === w.branch && isPrFrom(head, p);
    const latest = prs.filter(own).sort((a, b) => b.number - a.number)[0];
    if (!latest || latest.state === "OPEN") continue;
    notices.push({
      project_id: projectId,
      worktree: w.path,
      branch: w.branch,
      pr: { number: latest.number, title: latest.title, url: latest.url, state: latest.state },
      dismissed: opts.dismissed.has(latest.number),
      cleaning: false,
    });
  }
  return notices;
}

/** ワークツリーと、取り出しているブランチの組（同じかを比べる文字） */
const workplacesOf = (worktrees: readonly Pick<GitWorktree, "path" | "branch">[]) => JSON.stringify(worktrees.map((w) => [w.path, w.branch]));

interface WatchOptions {
  /** 自分の表の店（確認を閉じた PR）と、見張るプロジェクト */
  store: Pick<GitHubStores, "prNotices"> & Pick<ChatStoreDeps, "projects">;
  publish: (event: BusEvent) => void;
  clock: Clock;
  /** ワークツリーの一覧（git worktree list）と、PR の一覧（gh pr list）。テストでは差し替える */
  listWorktrees: (repo: string) => Promise<GitWorktree[]>;
  listPullRequests: (repo: string, target: GitHubTarget) => Promise<BranchPullRequest[]>;
  /** 連携先の GitHub のリポジトリ（git の remote とプロジェクトの選択から。GitHub でなければ null。テストでは差し替える） */
  resolveTarget?: (repo: string, chosen: string | null) => Promise<GitHubTarget | null>;
  /** フォルダが Git で管理されているか（テストでは差し替える） */
  isGitRepo?: (repo: string) => Promise<boolean>;
  /**
   * 同じ間隔で、プロジェクトごとに一緒に確かめるもの（CI の失敗の見張り。ワークツリーの有無・PR の見張りの設定によらず、GitHub に聞くときだけ呼ぶ。
   * 失敗してもほかの確かめは止めない）
   */
  alsoCheck?: (project: Project) => Promise<void>;
  /** GitHub に聞くたびに、取った PR の一覧（target = その連携先）を渡す（ワークツリーの元のブランチのマージを見つける。失敗しても知らせは出す） */
  onPullRequests?: (project: Project, target: GitHubTarget, prs: readonly BranchPullRequest[]) => Promise<void>;
}

/**
 * ワークツリーの PR の見張り。5 分ごとと、画面がウィンドウに戻ったときに、ワークツリーのあるプロジェクトだけ GitHub に 1 回ずつ聞く
 * （プロジェクトの設定で見張らないことにしたもの・GitHub の remote がないものは聞かない。連携先の remote・アカウントはプロジェクトの選択のとおり）
 * （ワークツリーがなければ聞かない。gh がない・ログインしていない・GitHub でないなどで聞けなければ、そのプロジェクトは前の知らせのまま）。
 * 知らせはメモリに持ち、変わったら SSE の worktree_prs で配る。ワークツリーを消した・ブランチを切り替えたときは、GitHub に聞き直さずに覚えた PR の一覧で作り直す
 */
export class WorktreePrWatch {
  private readonly opts: WatchOptions;
  private readonly notices = new Map<number, WorktreePrNotice[]>();
  /** プロジェクトごとに最後に取った PR の一覧と、そのときの連携先（作り直しに使う。手元のブランチのプッシュ先は変わるので、覚えずに毎回読む） */
  private readonly prs = new Map<number, { prs: BranchPullRequest[]; target: GitHubTarget }>();
  /** プロジェクトごとに最後に作った知らせの、ワークツリーとブランチの組（workplacesOf。作っている途中はない = その間の切り替えは、必ず作り直す） */
  private readonly shownFor = new Map<number, string>();
  /** プロジェクトごとの、GitHub に聞いた回・知らせを作った回（待つ間に次の回が始まっていたら、古いほうを捨てる） */
  private readonly rounds = { ask: new Map<number, number>(), build: new Map<number, number>() };
  /** 消している途中のワークツリー（`プロジェクト:フォルダ`。知らせの cleaning。作り直しても付け直す） */
  private readonly cleaning = new Set<string>();
  /** 5 分ごと（始めたらすぐ 1 回）。ウィンドウに戻ったときの取り直しは 30 秒以内ならまとめる */
  private readonly poller: Poller;

  constructor(opts: WatchOptions) {
    this.opts = opts;
    this.poller = createPoller({ intervalMs: PR_WATCH_INTERVAL_MS, minGapMs: REFRESH_MIN_MS, runAtStart: true, run: () => this.runAll(), clock: opts.clock });
  }

  start() {
    this.poller.start();
  }

  stop() {
    this.poller.stop();
  }

  /** いまの知らせ（すべてのプロジェクト） */
  list(): WorktreePrNotice[] {
    return [...this.notices.values()].flat();
  }

  /** 画面がウィンドウに戻ったとき（30 秒以内の続けての取り直しはまとめる）。取り直したあとの知らせを返す */
  async refresh(): Promise<WorktreePrNotice[]> {
    await this.poller.refresh();
    return this.list();
  }

  /** すべてのプロジェクトを GitHub に聞いて確かめる（同時に頼まれても 1 回。ウィンドウに戻ったときの 30 秒は、ここから数える） */
  checkAll(): Promise<void> {
    return this.poller.refresh({ force: true });
  }

  private async runAll(): Promise<void> {
    // 共通は Git で管理しないので聞かない
    const projects = this.opts.store.projects.list().filter(isActiveUserProject);
    const alive = new Set(projects.map((p) => p.id));
    for (const id of [...this.notices.keys()]) if (!alive.has(id)) this.set(id, []);
    for (const project of projects) await this.check(project.id).catch(() => undefined);
  }

  /** ワークツリーを消した・戻したあと: GitHub に聞き直さず、覚えた PR の一覧で、いまのワークツリーから知らせを作り直す（すべてのプロジェクト） */
  async recomputeAll(): Promise<void> {
    for (const project of this.opts.store.projects.list()) {
      if (this.prs.has(project.id)) await this.build(project.id, { forget: true }).catch(() => undefined);
    }
  }

  /**
   * ワークツリーの HEAD が動いた（コミットでも来る）: 取り出しているブランチが替わっていたら、覚えた PR の一覧で知らせを作り直す（替わる前のブランチの知らせから、いまのブランチを片付けさせない）。
   * 確認を閉じた覚えは残す（リベースの間だけブランチから外れることがある）
   */
  async branchesChanged(projectId: number): Promise<void> {
    const project = this.opts.store.projects.get(projectId);
    if (!project || !this.prs.has(projectId)) return;
    const { worktrees } = await this.worktreesOf(project).catch(() => ({ worktrees: null }));
    if (worktrees !== null && workplacesOf(worktrees) !== this.shownFor.get(projectId)) await this.build(projectId, { forget: false }).catch(() => undefined);
  }

  /** プロジェクトの GitHub の連携（アカウント・連携先・見張るか）を変えたとき: そのプロジェクトだけ聞き直す */
  async checkProject(projectId: number): Promise<void> {
    this.prs.delete(projectId);
    await this.check(projectId).catch(() => undefined);
  }

  /** そのワークツリーを消し始めた・消し終えた（知らせを「片付け中」にする・戻す） */
  setCleaning(projectId: number, folder: string, on: boolean) {
    const key = `${projectId}:${folder}`;
    if (on) this.cleaning.add(key);
    else this.cleaning.delete(key);
    this.set(projectId, this.notices.get(projectId) ?? []);
  }

  /** 確認を閉じた（同じ PR では確認を出し直さない） */
  dismiss(projectId: number, prNumber: number) {
    this.opts.store.prNotices.dismiss(projectId, prNumber);
    const current = this.notices.get(projectId) ?? [];
    this.set(
      projectId,
      current.map((n) => (n.pr.number === prNumber ? { ...n, dismissed: true } : n)),
    );
  }

  /** プロジェクトを GitHub に聞いて確かめる（gh は選んだアカウントで動かす） */
  private async check(projectId: number): Promise<void> {
    // 順番を待つ間に、設定を変えた・消したことがある
    const project = this.opts.store.projects.get(projectId);
    if (!project) return this.set(projectId, []);
    await runAsGitHubAccount(project.github_account, () => this.ask(project)).catch(() => undefined);
    if (project.archived_at === null) await this.opts.alsoCheck?.(project).catch(() => undefined);
  }

  /** そのプロジェクトの次の回を始め、まだいちばん新しい回かを答える関数を返す */
  private begin(kind: "ask" | "build", projectId: number): () => boolean {
    const rounds = this.rounds[kind];
    const round = (rounds.get(projectId) ?? 0) + 1;
    rounds.set(projectId, round);
    return () => rounds.get(projectId) === round;
  }

  /** 知らせを出しうるワークツリーと、ブランチから外れたワークツリーがあるか（リベースの途中かもしれない） */
  private async worktreesOf(project: Project): Promise<{ worktrees: GitWorktree[]; detached: boolean }> {
    const all = (await this.opts.listWorktrees(project.repo_path)).filter((w) => !w.main && !w.prunable);
    return { worktrees: all.filter((w) => w.branch), detached: all.some((w) => !w.branch) };
  }

  /** PR の一覧を取り直して、知らせを作る（見張らない設定・Git でない・ワークツリーがない・GitHub の remote がなければ、聞かずに知らせなしにする） */
  private async ask(project: Project): Promise<void> {
    const latest = this.begin("ask", project.id);
    const { id, repo_path: repo } = project;
    const watching = project.pr_watch && project.archived_at === null && (await (this.opts.isGitRepo ?? isGitWorkTree)(repo));
    const places = watching ? await this.worktreesOf(project) : null;
    const none = places !== null && places.worktrees.length === 0;
    const target = watching && !none ? await (this.opts.resolveTarget ?? resolveGitHubTarget)(repo, project.github_remote) : null;
    const prs = target && (await this.opts.listPullRequests(repo, target));
    // 待つ間に、設定を変えたなどで聞き直していれば、その答えに任せる
    if (!latest()) return;
    if (target && prs) this.prs.set(id, { prs, target });
    else this.prs.delete(id);
    if (none && !places.detached) this.opts.store.prNotices.keepOnly(id, []);
    await this.build(id, { forget: true });
    // 覚えた一覧からの作り直し（build）では渡さない（ブランチを切り替えただけでも走る）
    if (target && prs && latest()) await this.opts.onPullRequests?.(project, target, prs).catch(() => undefined);
  }

  /**
   * 覚えた PR の一覧と、いまの設定・ワークツリー・プッシュ先から知らせを作る（聞いている間に変わるので、どれもここで読み直す）。
   * forget: 知らせのなくなった PR の、確認を閉じた覚えを消す（ブランチから外れたワークツリーがある間は残す: リベースが終われば、同じ PR の知らせに戻る）
   */
  private async build(projectId: number, { forget }: { forget: boolean }): Promise<void> {
    const latest = this.begin("build", projectId);
    const { store } = this.opts;
    this.shownFor.delete(projectId);
    const known = this.prs.get(projectId);
    const project = store.projects.get(projectId);
    const { worktrees, detached } = known && project ? await this.worktreesOf(project) : { worktrees: [], detached: false };
    const branches = worktrees.flatMap((w) => w.branch ?? []);
    const heads = known && project && branches.length > 0 ? await readPrHeads(project.repo_path, known.target, branches).catch(() => null) : new Map<string, PrHead>();
    if (!latest()) return;
    this.shownFor.set(projectId, workplacesOf(worktrees));
    if (!known || !project?.pr_watch || project.archived_at !== null) return this.set(projectId, []);
    if (heads === null) {
      // プッシュ先を読めなければ、いまもあるものの知らせを残す（空とみなすと、知らせも、確認を閉じた覚えも消える）
      const places = new Set(worktrees.map((w) => workplacesOf([w])));
      return this.set(projectId, (this.notices.get(projectId) ?? []).filter((n) => places.has(workplacesOf([{ path: n.worktree, branch: n.branch }]))));
    }
    const notices = noticesFor(projectId, worktrees, known.prs, { dismissed: store.prNotices.dismissed(projectId), headOf: (branch) => heads.get(branch) });
    if (forget && !detached) store.prNotices.keepOnly(projectId, notices.map((n) => n.pr.number));
    this.set(projectId, notices);
  }

  /** 知らせを入れ替え、変わったときだけ配る */
  private set(projectId: number, list: WorktreePrNotice[]) {
    const before = this.notices.get(projectId) ?? [];
    const notices = list.map((n) => ({ ...n, cleaning: this.cleaning.has(`${projectId}:${n.worktree}`) }));
    if (notices.length === 0) this.notices.delete(projectId);
    else this.notices.set(projectId, notices);
    if (JSON.stringify(before) !== JSON.stringify(notices)) this.opts.publish({ type: "worktree_prs", project_id: projectId, notices });
  }
}
