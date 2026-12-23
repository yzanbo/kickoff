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
}

/**
 * ワークツリーの PR の見張り。5 分ごとと、画面がウィンドウに戻ったときに、ワークツリーのあるプロジェクトだけ GitHub に 1 回ずつ聞く
 * （プロジェクトの設定で見張らないことにしたもの・GitHub の remote がないものは聞かない。連携先の remote・アカウントはプロジェクトの選択のとおり）
 * （ワークツリーがなければ聞かない。gh がない・ログインしていない・GitHub でないなどで聞けなければ、そのプロジェクトは前の知らせのまま）。
 * 知らせはメモリに持ち、変わったら SSE の worktree_prs で配る。ワークツリーを消したときは、GitHub に聞き直さずに覚えた PR の一覧で作り直す
 */
export class WorktreePrWatch {
  private readonly opts: WatchOptions;
  private readonly notices = new Map<number, WorktreePrNotice[]>();
  /** プロジェクトごとに最後に取った PR の一覧と、そのときの連携先・手元のブランチのプッシュ先（ワークツリーを消した・戻したときの作り直しに使う） */
  private readonly prs = new Map<number, { prs: BranchPullRequest[]; target: GitHubTarget; heads: Map<string, PrHead> }>();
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
    for (const project of projects) await this.check(project, true).catch(() => undefined);
  }

  /** ワークツリーを消した・戻したあと: GitHub に聞き直さず、覚えた PR の一覧で、いまのワークツリーから知らせを作り直す（すべてのプロジェクト） */
  async recomputeAll(): Promise<void> {
    for (const project of this.opts.store.projects.list()) {
      if (this.prs.has(project.id)) await this.check(project, false).catch(() => undefined);
    }
  }

  /** プロジェクトの GitHub の連携（アカウント・連携先・見張るか）を変えたとき: そのプロジェクトだけ聞き直す */
  async checkProject(projectId: number): Promise<void> {
    const project = this.opts.store.projects.get(projectId);
    if (!project) return this.set(projectId, []);
    this.prs.delete(projectId);
    await this.check(project, true).catch(() => undefined);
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

  /** プロジェクトを確かめる（見張らない設定・Git でない・GitHub の remote がなければ知らせなし。gh は選んだアカウントで動かす） */
  private async check(project: Project, ask: boolean): Promise<void> {
    await runAsGitHubAccount(project.github_account, () => this.checkAs(project, ask)).catch(() => undefined);
    if (ask && project.archived_at === null) await this.opts.alsoCheck?.(project).catch(() => undefined);
  }

  private async checkAs(project: Project, ask: boolean) {
    const { id: projectId, repo_path: repo } = project;
    if (!project.pr_watch || project.archived_at !== null) {
      this.prs.delete(projectId);
      return this.set(projectId, []);
    }
    if (!(await (this.opts.isGitRepo ?? isGitWorkTree)(repo))) return this.set(projectId, []);
    const worktrees = (await this.opts.listWorktrees(repo)).filter((w) => !w.main && w.branch && !w.prunable);
    if (worktrees.length === 0) {
      // 消したあとの作り直しなら、覚えた一覧は残す（ゴミ箱から戻したら、聞き直さずに知らせを出す）
      if (ask) this.prs.delete(projectId);
      this.opts.store.prNotices.keepOnly(projectId, []);
      return this.set(projectId, []);
    }
    const branches = worktrees.flatMap((w) => w.branch ?? []);
    let known = this.prs.get(projectId);
    if (ask || !known) {
      const target = await (this.opts.resolveTarget ?? resolveGitHubTarget)(repo, project.github_remote);
      if (!target) {
        this.prs.delete(projectId);
        return this.set(projectId, []);
      }
      // 読めなければ投げて、前の知らせのままにする（空とみなすと、知らせも、確認を閉じた覚えも消える）
      const heads = await readPrHeads(repo, target, branches);
      known = { prs: await this.opts.listPullRequests(repo, target), target, heads };
      this.prs.set(projectId, known);
    } else {
      // 前に聞いたあとで増えたワークツリー（ゴミ箱から戻したものなど）のプッシュ先を足す。読めなければ、次に聞くまで知らせない
      const { heads, target } = known;
      const added = branches.filter((branch) => !heads.has(branch));
      if (added.length > 0) for (const [branch, head] of await readPrHeads(repo, target, added).catch(() => new Map<string, PrHead>())) heads.set(branch, head);
    }
    const { store } = this.opts;
    const { prs, heads } = known;
    const notices = noticesFor(projectId, worktrees, prs, { dismissed: store.prNotices.dismissed(projectId), headOf: (branch) => heads.get(branch) });
    // 片付けて知らせがなくなった PR は、閉じた覚えも消す
    store.prNotices.keepOnly(
      projectId,
      notices.map((n) => n.pr.number),
    );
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
