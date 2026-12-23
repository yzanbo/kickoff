// ワークツリーを消す手順（画面の「消す」と AI の後始末が通る）。すぐ済ませる手順: 重ねた頼みか → 作業中か → 片付け中の印 → 確かめ → 追いかけ先・実行環境の覚えを先に読む
// → フォルダごとゴミ箱へ移す（失敗時の戻し）→ 内蔵ターミナルを止める（選んだとき）→ チャットを本体へ → 範囲を空ける → 消した知らせ、で返す。時間のかかる後片付け（Docker・リモート・本体の pull・
// 外付けから写す）は cleanup.ts が裏で続ける
import path from "node:path";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import type { ChatRunPort, ChatStoreDeps, WorkplaceHold } from "@/features/chat/core/index";
import type { ComposeReader } from "@/features/docker/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { RunningTerminalsPort, WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { isInside, realPathOrSelf } from "@/foundation/core/system/paths";
import { dropWorktreeRecord, missingVolumeOf } from "@/foundation/core/workplace/folderState";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { GitApi } from "@/features/git/core/index";
import { BranchGoneError, deleteSavedBranch, dropBranchItem, saveBranchItem } from "./branchRemove";
import { folderKey, remoteBranchKey, type WorktreeCleanups } from "./cleanup";
import { cleanupSteps, type CleanupStepDeps } from "./cleanupSteps";
import { discardWorktree } from "./discard";
import type { WorktreeStores } from "./db/stores";
import type { WorktreeEnvService } from "./env/service";
import type { WorktreeEvents } from "./events";
import { inspectWorktree, type MergeCheck } from "./inspect";
import type { RemoteBranches } from "./remoteBranches";
import { finishedText, lossText, type FinishOutcome } from "./report";
import { awaitingCopy } from "./trashCopy";

/** 消し方（画面の「消す」の選択と、AI の後始末の決まった選び方） */
export interface FinishOptions {
  /** コミットしていない変更がある・あるか分からないときも消す（変更はフォルダごとゴミ箱へ移る） */
  force: boolean;
  /** 頼んだ人に見せたフォルダの様子（消す直前に違っていれば断る。見せていなければ省く） */
  folder?: FolderState;
  /** 確かめたときのブランチと先（消す直前に違っていれば断る。確かめていなければ省く） */
  seen?: { branch: string | null; tip: string | null };
  /** 取り出していたブランチも消す（先は、取り込み済みでも控えに入れる） */
  deleteBranch: boolean;
  /** Kickoff が組の名前を割り当てたワークツリーなら、その組のコンテナとデータも消す */
  downVolumes: boolean;
  /** このワークツリーの DB から作った DB クライアントの接続も消す（消さなければ結び付きだけ外す） */
  dropDbConnections: boolean;
  /** GitHub 側のブランチも消す頼み（確かめて「消せる」だったものだけを渡す。消す直前に裏でもう一度確かめる。消さないなら null） */
  remote: RemoteDeleteRequest | null;
  /** そのワークツリーのフォルダ（とその中）で開いている内蔵ターミナルを止める（フォルダがゴミ箱へ移るので、残すと中のサーバーがゴミ箱の中で動き続けてポートも握ったままになる） */
  closeTerminals: boolean;
  /** 消したあと本体を最新にする（PR がマージされたあとの片付け。後片付けで） */
  pullMain: boolean;
  /** 頼んだチャット（AI。ゴミ箱の「誰が消したか」・後片付けができなかったときのお知らせ。画面からなら null） */
  byChatId: number | null;
  /** 頼んだウィンドウ（後片付けの知らせに載せる。AI・付けなかったら null） */
  windowId: string | null;
  /** 呼ぶ側が付けた片付け中の印（その印のまま消し、外すのも呼ぶ側。省けば、消す間だけ自分で付ける） */
  hold?: WorkplaceHold;
}

/** 本体へ戻したが、会話を引き継げなかったチャットと理由 */
export interface FailedMove {
  chatId: number;
  reason: string;
}

/** そのフォルダの内蔵ターミナルを数える・止める関数（terminal が createTerminal の中で worktrees.api.provideTerminals で登録する。数えるのは作業場所を移すときと同じ関数） */
export interface WorktreeTerminalsPort extends RunningTerminalsPort {
  /** dir（とその中）で動いているターミナルを、どのプロジェクトのものもすべて止める（つないでいるタブには止めた理由と終わりを知らせる） */
  stop(dir: string): void;
}

/** 消した結果 */
export interface FinishResult {
  worktrees: GitWorktree[];
  outcome: FinishOutcome;
  text: string;
  /** 裏で続ける後片付けの ID（なければ null） */
  cleanupId: string | null;
  failedMoves: FailedMove[];
  /** 消えたあとで、ゴミ箱の控えを合わせられなかった（なければ null） */
  branchGone: BranchGoneError | null;
}

export interface WorktreeRemoverDeps {
  store: Pick<WorktreeStores, "worktreeEnvs"> & Pick<ChatStoreDeps, "projects" | "chats">;
  runner: ChatRunPort;
  moveWorkplace: WorkplaceMoveApi["move"];
  envs: WorktreeEnvService;
  /** 後片付け（重ねた頼みの見分けも） */
  cleanups: WorktreeCleanups;
  /** 本体を最新にする（後片付けの pull） */
  pull: CleanupStepDeps["pull"];
  /** ブランチとフォルダのない記録を消すのを、自動のフェッチとぶつけない */
  withRepoLock: GitApi["withRepoLock"];
  /** compose のファイルがあるか（「コンテナとデータも消す」で組を共有していたかの見分け） */
  compose: Pick<ComposeReader, "findFiles">;
  trashBin: TrashApi;
  /** 内蔵ターミナル（terminal が登録した関数。なければ止めない） */
  terminals: () => WorktreeTerminalsPort | null;
  workplace: Pick<WorkplaceKit, "projectScopes">;
  /** GitHub 側のブランチを消す（後片付けの手順） */
  remoteBranches: Pick<RemoteBranches, "remove">;
  mergeChecks: readonly MergeCheck[];
  events: WorktreeEvents;
}

export class WorktreeRemover {
  constructor(private readonly deps: WorktreeRemoverDeps) {}

  /**
   * そのワークツリーを作業場所にしているチャットの持ち主（プロジェクトと、そのプロジェクトから見た作業場所）。同じリポジトリの中の別のフォルダを本体にしている
   * プロジェクトも、同じワークツリーの中で作業していることがある（ブランチが同じなら使い回す）ので、リポジトリの一番上（本体の root）の下にあるプロジェクトをすべて見る
   */
  usersOf(worktree: GitWorktree, list: GitWorktree[]) {
    const top = list.find((w) => w.main)?.root;
    if (!top) return [];
    // 登録したパスがシンボリックリンクを含むこともある（/var → /private/var）ので、実体で比べる
    return this.deps.store.projects.list()
      .map((p) => ({ id: p.id, real: realPathOrSelf(p.repo_path) }))
      .filter((p) => p.real === top || p.real.startsWith(`${top}/`))
      .map((p) => ({ projectId: p.id, path: path.join(worktree.root, path.relative(top, p.real)) }));
  }

  /** そのワークツリーの中を本体のフォルダにしているプロジェクト（git の本体でなくても、消すとプロジェクトごと使えなくなる） */
  projectIn(worktree: GitWorktree): Project | undefined {
    const root = realPathOrSelf(worktree.root);
    return this.deps.store.projects.list().find((p) => isInside(root, realPathOrSelf(p.repo_path)));
  }

  /** そのワークツリーを作業場所にしているチャット（usersOf の持ち主の全部。アーカイブしたものも） */
  chatsOf(users: { projectId: number; path: string }[]): Chat[] {
    return users.flatMap((u) => this.deps.store.chats.inWorktree(u.projectId, u.path));
  }

  /** そのワークツリーで作業中のチャットがあるか（settling: 作業の終わりにすること（この片付けを待つ予約した移動）の間は数えないチャット） */
  busyIn(users: { projectId: number; path: string }[], settling: number | null = null) {
    return this.chatsOf(users).some((c) => this.deps.runner.isBusy(c.id) && !(c.id === settling && this.deps.runner.live(c.id).phase === "settling"));
  }

  /** そのフォルダを消している途中・後片付けの途中か（重ねて消す頼みは 409） */
  removing(folder: string): boolean {
    return this.deps.cleanups.busy(folderKey(folder));
  }

  /** 重なりを見る鍵（フォルダと、一緒に消す GitHub 側のブランチ） */
  private async keysOf(project: Project, folder: string, remote: RemoteDeleteRequest | null): Promise<string[]> {
    return [folderKey(folder), ...(remote ? [remoteBranchKey(await gitCommonDir(project.repo_path), remote.target)] : [])];
  }

  /** 消す前の確かめ（プロジェクトの頼みの包みの中で） */
  inspect(project: Project, worktree: GitWorktree, list: GitWorktree[]) {
    return this.deps.workplace.projectScopes.run(project, () => inspectWorktree(project, worktree, list, this.deps.mergeChecks));
  }

  /**
   * ワークツリーを消す（画面の API と AI の後始末で共通）。そこで作業中のチャットがあれば 409。フォルダと git の管理フォルダを Kickoff のゴミ箱の 1 件へ移して 3 日残す
   * （deleteBranch なら、取り込み済みでもブランチの先を控えの参照に入れる。フォルダがすでになければ git の記録だけを消す）。消えたら、そこで作業していたチャット
   * （同じリポジトリのほかのプロジェクトのものも）を本体に戻してお知らせを残し、ポートの範囲を空けて、消した知らせを流す（DB の接続の結び付き・PR の知らせ）。
   * ここまでで返し、Docker の組・リモートのブランチ・本体の pull・外付けから写すのは後片付けとして裏で続ける（cleanupId）。消している途中・後片付けの途中なら 409
   */
  async remove(project: Project, folder: string, opts: FinishOptions): Promise<FinishResult> {
    const result = await this.removeKeeping(project, folder, opts);
    if (result.branchGone) throw result.branchGone;
    return result;
  }

  /** remove と同じ。消えたあとの失敗を投げずに結果に入れる（消えたものとして数える呼ぶ側のため） */
  async removeKeeping(project: Project, folder: string, opts: FinishOptions): Promise<FinishResult> {
    const release = this.deps.cleanups.claim(await this.keysOf(project, folder, opts.remote), { kind: "worktree", name: path.basename(folder) });
    // 消している間は PR の知らせを「片付け中」にする（どの画面・端末にも。消せたら知らせは changed で消え、消せなければ戻る）
    const removing = (on: boolean) => this.deps.events.removing({ project_id: project.id, path: folder, removing: on });
    removing(true);
    try {
      return await this.deps.workplace.projectScopes.run(project, () => this.removeAs(project, folder, opts));
    } finally {
      release();
      removing(false);
    }
  }

  /**
   * 片付け中の印を付けて消す（確かめてから消し終えるまで何度も待つので、その間に作業を始める・このフォルダを使い始めるのを断る）。
   * 使っているチャットを集めてから印を付けるまでは、待ちを挟まない（挟むと、集めたあとに来たチャットに印が付かない）
   */
  private async removeAs(project: Project, folder: string, opts: FinishOptions): Promise<FinishResult> {
    const list = await listWorktrees(project.repo_path, { fresh: true });
    const target = list.find((w) => w.path === folder);
    if (!target) throw new NotFound("ワークツリーが見つかりません");
    if (target.main) throw new Invalid("本体のフォルダは消せません");
    const owner = this.projectIn(target);
    if (owner) throw new Invalid(`プロジェクト「${owner.name}」のフォルダなので消せません`);
    const users = this.usersOf(target, list);
    if (this.busyIn(users, opts.byChatId)) throw new Conflict("このワークツリーで作業中のチャットがあります。終わってから消してください");
    const hold = opts.hold ?? this.deps.runner.holdWorkplace({ roots: [target.root], chatIds: this.chatsOf(users).map((c) => c.id), settling: opts.byChatId });
    try {
      return await this.removeHeld(project, target, list, opts);
    } finally {
      if (!opts.hold) hold.release();
    }
  }

  private async removeHeld(project: Project, target: GitWorktree, list: GitWorktree[], opts: FinishOptions): Promise<FinishResult> {
    const { store, trashBin, envs, events } = this.deps;
    const repo = project.repo_path;
    const folder = target.path;
    const users = this.usersOf(target, list);
    const facts = await inspectWorktree(project, target, list, this.deps.mergeChecks);
    if (opts.folder !== undefined && opts.folder !== facts.folder) throw new Invalid("ワークツリーのフォルダの様子が変わりました。もう一度確かめてください");
    if (opts.seen && (opts.seen.branch !== facts.branch || opts.seen.tip !== facts.tip)) throw new Invalid("確かめたあとで、ワークツリーのブランチかコミットが変わりました。もう一度確かめてください");
    // 画面・AI・スマホ・タスクの片付けのどれもここを通る。Conflict にすると、AI には作業中のチャットがあると伝わるので Invalid
    const volume = facts.folder !== "present" ? await missingVolumeOf(target.root) : null;
    if (volume !== null) throw new Invalid(`ワークツリーのあるディスク「${volume}」が見えません。外れているかもしれないので、片付けられません（つなぎ直してから、もう一度試してください）`);
    // git worktree remove と同じ守り（変更ごと消すのは確かめてから force で頼まれたときだけ）
    if (target.locked) throw new Invalid("ロックされたワークツリーは消せません（git worktree unlock で外してから消してください）");
    if (!opts.force && facts.changes === null) throw new Invalid("ワークツリーにコミットしていない変更があるか調べられませんでした");
    if (!opts.force && facts.changes !== 0) throw new Invalid(`ワークツリーにコミットしていない変更があります（${facts.changes} ファイル）`);
    // 数えられなかったときは、変更があったものとして扱う
    const loseChanges = facts.changes !== 0;
    // ブランチから外れたワークツリーは、残すブランチがないので、いつも控えに入れる。数えられなかったときも、失うものとして扱う
    const loseCommits = (opts.deleteBranch || facts.branch === null) && facts.merged === null && facts.unmerged !== 0 && facts.tip !== null;
    // 控えに入れるかは、失うコミットの数とは別に決める: 取り込み済みでも、squash でマージしてリモートのブランチも消すと、消したコミットを指すものがなくなり、git の掃除のあとは戻せない
    const deletesBranch = opts.deleteBranch && facts.branch !== null;
    const savedTip = deletesBranch || loseCommits ? facts.tip : null;
    const loss = lossText({ ...facts, changes: loseChanges ? facts.changes : 0, unmerged: loseCommits ? facts.unmerged : 0 });
    const label = `ワークツリー ${facts.branch ?? path.basename(target.root)}${loss ? `（${loss}）` : ""}`;
    const details: WorktreeTrashDetails = { branch: facts.branch, head: target.head || null, has_branch_ref: savedTip !== null, has_changes_ref: false };
    // 頼んだあとで別のブランチに切り替わっていたら、確かめた相手はもうこのワークツリーのものではない
    const remote = deletesBranch && opts.remote?.target.branch === facts.branch ? opts.remote : null;
    // 組の名前も先に読む（フォルダを移したあとに画面が一覧を取り直すと、一覧にないワークツリーの覚えとして消える = 範囲を空ける時には残っていないことがある）
    const composeNames = store.worktreeEnvs.get(folder)?.compose_names.map((c) => c.name) ?? [];
    const hasCompose = facts.folder === "present" && this.deps.compose.findFiles(target.path).length > 0;
    const moved = this.chatsOf(users);
    const failedMoves: FailedMove[] = [];
    // そこで作業していたチャットを本体に戻す。作業フォルダが変わるので、作業場所を移すのと同じく会話を新しいセッションに写して区切りを置く
    // （区切りの 1 行と AI への知らせに、片付けたことと控えに入れたかを書く）。ゴミ箱のチャットは付け替えるだけ
    const clearChats = async () => {
      for (const chat of moved) await this.deps.moveWorkplace(chat.id, { worktreePath: null, reason: "worktree_finished", backedUp: loseChanges, finishedBranch: facts.branch }).catch((e: unknown) => void failedMoves.push({ chatId: chat.id, reason: errorMessage(e) }));
      for (const u of users) store.chats.clearWorktree(u.projectId, u.path, facts.branch);
    };
    // 消すと、ブランチの先と追いかけ先の設定も読めなくなる
    if (facts.branch !== null) await events.beforeRemove({ project, branch: facts.branch, chat_ids: moved.map((c) => c.id) });
    let trashId: string | null = null;
    // ブランチが消えたあとの失敗。片付けは最後まで進め、結果に入れて知らせる
    let branchGone: BranchGoneError | null = null;
    let copyTrashId: string | null = null;
    if (facts.folder !== "present") {
      // フォルダがすでにない・別のものに替わった: git のその 1 件の記録だけを消す（コミットだけ控えの参照に入れる。いまあるフォルダには触らない）
      // 戻せるのはブランチだけなので、件はワークツリーでなくブランチとして残す（外れていたものは名前がないので、番号とフォルダの名前で見分ける）
      const name = facts.branch ?? `${savedTip?.slice(0, 7)}（ワークツリー ${path.basename(target.root)}）`;
      trashId = savedTip ? await saveBranchItem(trashBin, project, { label: `ブランチ ${name}${loss ? `（${loss}）` : ""}`, byChatId: opts.byChatId, details: { branch: facts.branch, tip: savedTip } }) : null;
      try {
        await this.deps.withRepoLock(repo, "user", async () => {
          await dropWorktreeRecord(repo, target.root);
          forgetWorktrees(repo);
          if (deletesBranch && trashId && savedTip) await deleteSavedBranch(repo, facts.branch!, { trashId, tip: savedTip });
        });
      } catch (e) {
        if (e instanceof BranchGoneError) branchGone = e;
        else {
          // 記録は消せてブランチだけ消せなかったなら、チャットは本体へ戻す。ブランチは残っているので控えは要らない。一覧も取れなければ、消えたか分からないので控えを残す
          const gone = await listWorktrees(repo, { fresh: true }).then((all) => !all.some((w) => w.path === folder), () => null);
          // 外れていたものの記録がもうない（ほかの git worktree prune など）なら、済んだものとして進める。控えまで消すと、コミットを指すものがなくなる
          if (!gone || facts.branch !== null) {
            if (gone) await clearChats();
            if (gone !== null && trashId) await dropBranchItem(trashBin, repo, trashId);
            throw e;
          }
        }
      }
    } else {
      // フォルダと git の管理フォルダをゴミ箱の 1 件へ移す（失敗したら元へ戻して投げる = 何も変えない）
      const deleteBranch = opts.deleteBranch ? facts.branch : null;
      const { item, branchGone: failed } = await discardWorktree(trashBin, { repo, root: target.root, projectId: project.id, byChatId: opts.byChatId, label, details, branchTip: savedTip, deleteBranch, withRepoLock: (run) => this.deps.withRepoLock(repo, "user", run) });
      branchGone = failed;
      trashId = item.id;
      if (awaitingCopy(item.details as WorktreeTrashDetails)) copyTrashId = item.id;
    }
    // 消えたのを確かめてから止める（移せなかったときはターミナルも残す = 何も変えない）。ワークツリーは一番上ごと消えるので一番上の中を見る
    if (opts.closeTerminals && facts.folder !== "replaced") this.deps.terminals()?.stop(target.root);
    const worktrees = await listWorktrees(repo, { fresh: true });
    await clearChats();
    // 範囲を空ける。コンテナとデータ（選ばれたとき。Kickoff が割り当てた組だけ。組の名前で消すのでフォルダがなくてよい）は後片付けで下ろす
    envs.release(folder);
    const docker: FinishOutcome["docker"] = !opts.downVolumes ? "none" : composeNames.length > 0 ? "removed" : hasCompose ? "kept_shared" : "none";
    // このワークツリーの DB から作った接続（選ばれたら消す。残すなら結び付きだけ外す。database が受ける）
    events.removed({ project_id: project.id, path: folder, branch: facts.branch, drop_db_connections: opts.dropDbConnections });
    // そのワークツリーの PR の知らせ・印を消す（GitHub には聞き直さない。github が受ける）
    await events.changed();
    const steps = cleanupSteps(this.deps, { composeNames: opts.downVolumes ? composeNames : [], removeRemote: remote && (() => this.deps.remoteBranches.remove(project, remote)), pullDir: opts.pullMain ? repo : null, copyTrashId });
    const cleanupId = this.deps.cleanups.start({ projectId: project.id, path: folder, branch: facts.branch, windowId: opts.windowId, byChatId: opts.byChatId, trashId: copyTrashId, keys: await this.keysOf(project, folder, remote), steps });
    const outcome: FinishOutcome = { branch: facts.branch, changes: facts.changes, merged: facts.merged, unmerged: facts.unmerged, trashId, folderInTrash: facts.folder === "present", docker, remote: remote && `${remote.target.remote}/${remote.target.branch}`, chats: moved.length, handover_failed: failedMoves.length };
    return { worktrees, outcome, text: finishedText(outcome), cleanupId, failedMoves, branchGone };
  }
}
