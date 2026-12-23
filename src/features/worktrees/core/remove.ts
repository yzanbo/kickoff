// ワークツリーを消す手順（画面の「消す」と AI の後始末が通る）。すぐ済ませる手順: 重ねた頼みか → 作業中か → 片付け中の印 → 確かめ → 追いかけ先・実行環境の覚えを先に読む
// → フォルダごとゴミ箱へ移す（失敗時の戻し）→ 内蔵ターミナルを止める（選んだとき）→ チャットを本体へ → 範囲を空ける → 消した知らせ、で返す。時間のかかる後片付け（Docker・リモート・本体の pull・
// 外付けから写す）は cleanup.ts が裏で続ける
import path from "node:path";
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
import { dropWorktreeRecord, missingVolumeOf } from "@/foundation/core/workplace/folderState";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { GitApi } from "@/features/git/core/index";
import { BranchGoneError, branchKeptText, branchRemains, deleteSavedBranch, dropBranchItem, saveBranchItem } from "./branchRemove";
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
import { WorktreeUsers } from "./users";

/** 消し方（画面の「消す」の選択と、AI の後始末の決まった選び方） */
export interface FinishOptions {
  /** コミットしていない変更がある・あるか分からないときも消す（変更はフォルダごとゴミ箱へ移る） */
  force: boolean;
  /** 頼んだ人に見せたフォルダの様子（消す直前に違っていれば断る。見せていなければ省く） */
  folder?: FolderState;
  /** 頼んだ人に見せたブランチと先（消す直前に違っていれば断る。先を見せていなければ tip を、どちらも見せていなければ seen を省く） */
  seen?: { branch: string | null; tip?: string | null };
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
  /** 消えたあとにできなかったこと（ゴミ箱の控えを合わせられなかったなら、戻し方も。なければ null）。消えてはいるので、失敗として扱わずに知らせる */
  warning: string | null;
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
  /** ワークツリーを使っているチャットとプロジェクト */
  readonly users: WorktreeUsers;

  constructor(private readonly deps: WorktreeRemoverDeps) {
    this.users = new WorktreeUsers(deps);
  }

  /** そのフォルダを消している途中・後片付けの途中か（重ねて消す頼みは 409） */
  removing(folder: string): boolean {
    return this.deps.cleanups.busy(folderKey(folder));
  }

  /** 重なりを見る鍵: 一緒に消す GitHub 側のブランチ */
  private async remoteKeyOf(project: Project, remote: RemoteDeleteRequest): Promise<string> {
    return remoteBranchKey(await gitCommonDir(project.repo_path), remote.target);
  }

  /** 消す前の確かめ（プロジェクトの頼みの包みの中で） */
  inspect(project: Project, worktree: GitWorktree, list: GitWorktree[]) {
    return this.deps.workplace.projectScopes.run(project, () => inspectWorktree(project, worktree, list, this.deps.mergeChecks));
  }

  /**
   * ワークツリーを消す（画面の API と AI の後始末で共通）。そこで作業中のチャットがあれば 409。フォルダと git の管理フォルダを Kickoff のゴミ箱の 1 件へ移して 3 日残す
   * （deleteBranch なら、取り込み済みでもブランチの先を控えの参照に入れる。フォルダがすでになければ git の記録だけを消す）。消えたら、そこで作業していたチャット
   * （同じリポジトリのほかのプロジェクトのものも）を本体に戻してお知らせを残し、ポートの範囲を空けて、消した知らせを流す（DB の接続の結び付き・PR の知らせ）。
   * ここまでで返し、Docker の組・リモートのブランチ・本体の pull・外付けから写すのは後片付けとして裏で続ける（cleanupId）。消している途中・後片付けの途中なら 409。
   * 消えたあとの失敗は投げず、残りの手順を進めて warning で返す
   */
  async remove(project: Project, folder: string, opts: FinishOptions): Promise<FinishResult> {
    const subject = { kind: "worktree", name: path.basename(folder) } as const;
    // フォルダは、待ちを挟まずに覚える（呼ぶ側が進めてよいかを見たあと、覚えるまでに終了へ入ると、待つ仕事に数えられずに途中で切れる）
    const releases = [this.deps.cleanups.claim([folderKey(folder)], subject)];
    try {
      if (opts.remote) releases.push(this.deps.cleanups.claim([await this.remoteKeyOf(project, opts.remote)], subject));
      return await this.removeClaimed(project, folder, opts);
    } finally {
      for (const release of releases) release();
    }
  }

  private async removeClaimed(project: Project, folder: string, opts: FinishOptions): Promise<FinishResult> {
    // 消している間は PR の知らせを「片付け中」にする（どの画面・端末にも。消せたら知らせは changed で消え、消せなければ戻る）
    const removing = (on: boolean) => this.deps.events.removing({ project_id: project.id, path: folder, removing: on });
    removing(true);
    try {
      return await this.deps.workplace.projectScopes.run(project, () => this.removeAs(project, folder, opts));
    } finally {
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
    const chats = this.users.chatsIn(target, list);
    if (this.users.busyAmong(chats, opts.byChatId)) throw new Conflict("このワークツリーで作業中のチャットがあります。終わってから消してください");
    const hold = opts.hold ?? this.deps.runner.holdWorkplace({ roots: [target.root], chatIds: chats.map((c) => c.id), settling: opts.byChatId });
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
    const places = this.users.placesIn(target, list);
    const facts = await inspectWorktree(project, target, list, this.deps.mergeChecks);
    // 別のものに替わっていれば、記録だけを外してフォルダには触らないので、いまそこを本体にしているプロジェクトがあってもよい
    const owner = facts.folder === "replaced" ? undefined : this.users.projectIn(target);
    if (owner) throw new Invalid(`プロジェクト「${owner.name}」のフォルダなので消せません`);
    if (opts.folder !== undefined && opts.folder !== facts.folder) throw new Invalid("ワークツリーのフォルダの様子が変わりました。もう一度確かめてください");
    if (opts.seen && (opts.seen.branch !== facts.branch || (opts.seen.tip !== undefined && opts.seen.tip !== facts.tip))) {
      await events.changed().catch(() => {}); // 見せた PR の知らせが、切り替える前のブランチのまま残っていることがある
      throw new Invalid("確かめたあとで、ワークツリーのブランチかコミットが変わりました。もう一度確かめてください");
    }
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
    const moved = this.users.chatsAt(places);
    const failedMoves: FailedMove[] = [];
    // そこで作業していたチャットを本体に戻す。作業フォルダが変わるので、作業場所を移すのと同じく会話を新しいセッションに写して区切りを置く
    // （区切りの 1 行と AI への知らせに、片付けたことと控えに入れたかを書く）。ゴミ箱のチャットは付け替えるだけ
    const clearChats = async () => {
      for (const chat of moved) await this.deps.moveWorkplace(chat.id, { worktreePath: null, reason: "worktree_finished", backedUp: loseChanges, finishedBranch: facts.branch }).catch((e: unknown) => void failedMoves.push({ chatId: chat.id, reason: errorMessage(e) }));
      for (const place of places) store.chats.clearWorktree(place.projectId, place.path, facts.branch);
    };
    const cleanupKeys = [folderKey(folder), ...(remote ? [await this.remoteKeyOf(project, remote)] : [])];
    // 消すと、ブランチの先と追いかけ先の設定も読めなくなる
    if (facts.branch !== null) await events.beforeRemove({ project, branch: facts.branch, chat_ids: moved.map((c) => c.id) });
    let trashId: string | null = null;
    // ブランチが消えたあとの失敗。片付けは最後まで進め、結果に入れて知らせる
    let branchGone: BranchGoneError | null = null;
    // ワークツリーは片付いたが、ブランチが残った（残ったかもしれない）理由と、ブランチから外れていてコミットの控えを作れなかった理由
    let [branchKept, unsaved]: [string | null, string | null] = [null, null];
    let copyTrashId: string | null = null;
    if (facts.folder !== "present") {
      // フォルダがすでにない・別のものに替わった: git のその 1 件の記録だけを消す（コミットだけ控えの参照に入れる。いまあるフォルダには触らない）
      // 戻せるのはブランチだけなので、件はワークツリーでなくブランチとして残す（外れていたものは名前がないので、番号とフォルダの名前で見分ける）
      const name = facts.branch ?? `${savedTip?.slice(0, 7)}（ワークツリー ${path.basename(target.root)}）`;
      trashId = savedTip ? await saveBranchItem(trashBin, project, { label: `ブランチ ${name}${loss ? `（${loss}）` : ""}`, byChatId: opts.byChatId, details: { branch: facts.branch, tip: savedTip } }) : null;
      /** 記録がまだあるか（一覧を取れなければ null） */
      const remains = () => listWorktrees(repo, { fresh: true }).then((all) => all.some((w) => w.path === folder), () => null);
      try {
        await this.deps.withRepoLock(repo, "user", async () => {
          // 確かめている間に、ほか（git worktree prune など）が先に記録を外していたら、外せたものとして続ける
          await dropWorktreeRecord(repo, target.root).catch(async (e: unknown) => {
            if ((await remains()) !== false) throw e;
          });
          forgetWorktrees(repo);
          if (deletesBranch && trashId && savedTip) await deleteSavedBranch(repo, facts.branch!, { trashId, tip: savedTip });
        });
      } catch (e) {
        if (e instanceof BranchGoneError) branchGone = e;
        else {
          const left = await remains();
          const branchLeft = facts.branch !== null && (await branchRemains(repo, facts.branch));
          // 控えが要らないのは、コミットを指すもの（ブランチか、外れたワークツリーの記録）が残っているときだけ。読めなければ残っていないとみなし、控えを残す
          if (trashId && (facts.branch === null ? left : branchLeft) === true) {
            await dropBranchItem(trashBin, repo, trashId);
            trashId = null;
          }
          if (left !== false) throw e;
          // 記録が外れていれば、ワークツリーはもう片付いている（ほかの git worktree prune と git branch -D が先に消したときも）。ブランチだけが残ったなら、残りの手順を進めて知らせる
          if (deletesBranch && branchLeft !== false) branchKept = branchKeptText(facts.branch!, e);
        }
      }
    } else {
      // フォルダと git の管理フォルダをゴミ箱の 1 件へ移す（失敗したら元へ戻して投げる = 何も変えない）
      const deleteBranch = opts.deleteBranch ? facts.branch : null;
      const { item, ...left } = await discardWorktree(trashBin, { repo, root: target.root, projectId: project.id, byChatId: opts.byChatId, label, details, branchTip: savedTip, deleteBranch, withRepoLock: (run) => this.deps.withRepoLock(repo, "user", run) });
      ({ branchGone, branchKept, unsaved } = left);
      trashId = item.id;
      if (awaitingCopy(item.details as WorktreeTrashDetails)) copyTrashId = item.id;
    }
    // ここから先の失敗を投げると「消せませんでした」と伝わり、残りの手順も飛ぶ。1 つずつ試し、できなかったことは結果に添える
    const troubles: string[] = [branchGone?.message, branchKept, unsaved].filter((text) => typeof text === "string");
    // 手元のブランチが残ったなら、GitHub 側にも触らない
    const remoteToo = branchKept === null ? remote : null;
    const attempt = async <T>(what: string, run: () => T | Promise<T>): Promise<T | null> => {
      try {
        return await run();
      } catch (e) {
        troubles.push(`${what}ができませんでした（${errorMessage(e)}）`);
        return null;
      }
    };
    // 消えたのを確かめてから止める（移せなかったときはターミナルも残す = 何も変えない）。ワークツリーは一番上ごと消えるので一番上の中を見る
    if (opts.closeTerminals && facts.folder !== "replaced") await attempt("内蔵ターミナルの停止", () => this.deps.terminals()?.stop(target.root));
    const worktrees = await attempt("ワークツリーの一覧の取り直し", () => listWorktrees(repo, { fresh: true }));
    await attempt("チャットを本体へ戻すこと", clearChats);
    // 範囲を空ける。コンテナとデータ（選ばれたとき。Kickoff が割り当てた組だけ。組の名前で消すのでフォルダがなくてよい）は後片付けで下ろす
    await attempt("ポートの範囲を空けること", () => envs.release(folder));
    const docker: FinishOutcome["docker"] = !opts.downVolumes ? "none" : composeNames.length > 0 ? "removed" : hasCompose ? "kept_shared" : "none";
    // このワークツリーの DB から作った接続（選ばれたら消す。残すなら結び付きだけ外す。database が受ける）
    await attempt("DB の接続の片付け", () => events.removed({ project_id: project.id, path: folder, branch: facts.branch, drop_db_connections: opts.dropDbConnections }));
    // そのワークツリーの PR の知らせ・印を消す（GitHub には聞き直さない。github が受ける）
    await attempt("PR の知らせの更新", () => events.changed());
    const steps = cleanupSteps(this.deps, { composeNames: opts.downVolumes ? composeNames : [], removeRemote: remoteToo && (() => this.deps.remoteBranches.remove(project, remoteToo)), pullDir: opts.pullMain ? repo : null, copyTrashId });
    const cleanupId = this.deps.cleanups.start({ projectId: project.id, path: folder, branch: facts.branch, windowId: opts.windowId, byChatId: opts.byChatId, trashId: copyTrashId, keys: cleanupKeys, steps });
    const outcome: FinishOutcome = { branch: facts.branch, changes: facts.changes, merged: facts.merged, unmerged: branchKept === null ? facts.unmerged : 0, branchKept: branchKept !== null, trashId, folderInTrash: facts.folder === "present", docker, remote: remoteToo && `${remoteToo.target.remote}/${remoteToo.target.branch}`, chats: moved.length, handover_failed: failedMoves.length };
    return { worktrees: worktrees ?? list.filter((w) => w !== target), outcome, text: finishedText(outcome), cleanupId, failedMoves, warning: troubles.length > 0 ? troubles.join("\n") : null };
  }
}
