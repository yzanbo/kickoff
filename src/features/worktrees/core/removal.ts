// ほかの機能が、自分の片付けの中でワークツリーも消すときに使うもの（確かめてから消すまでの間に、呼ぶ側が印を付けて自分の手順を挟めるように、
// 一覧・使っているチャット・失うもの・一緒に消せるもの・消すを分けて出す）。消す手順そのものは画面の「消す」と同じ WorktreeRemover
import type { Chat } from "@shared/chat/types";
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import { localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { RemoteBranchTarget, RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import type { RunningTerminal } from "@shared/workplaceMove/types";
import type { MoveBases, WorkplaceHold } from "@/features/chat/core/index";
import { hasGitWorkplace } from "@/features/projects/core/index";
import { missingVolumeOf, shownFolderState } from "@/foundation/core/workplace/folderState";
import { gitCommonDir } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { WorktreeStores } from "./db/stores";
import { hasRemoteIn, lossOf, type AlsoDeleting, type LossTarget } from "./loss";
import { BranchGoneError, removeBranch, type BranchRemoveDeps } from "./branchRemove";
import { remoteBranchKey, type WorktreeCleanups } from "./cleanup";
import { cleanupSteps, type CleanupStepDeps } from "./cleanupSteps";
import type { RemoteBranches } from "./remoteBranches";
import type { WorktreeRemover } from "./remove";
import type { FailedMove, WorktreeTerminalsPort } from "./removeTypes";

/** 消すときに、一緒に消すかを選べるもの */
export interface RemovalExtras {
  /** Kickoff が割り当てた Docker の組の名前 */
  compose_names: string[];
  /** このワークツリーの DB から作った接続 */
  db_connections: { id: number; name: string }[];
  /** 中で開いている内蔵ターミナル */
  terminals: RunningTerminal[];
}

/** 消し方（コミットしていない変更は、呼ぶ側が失うものとして見せたうえで force にする） */
export interface PlannedRemovalOptions {
  force: boolean;
  /** 見せたときのフォルダの様子（消す直前に違っていれば断る。記録だけを片付けるつもりが、戻ってきたフォルダごと消えるのを防ぐ） */
  folder: FolderState;
  /** 確かめたときのブランチと先（消す直前に違っていれば断る） */
  seen: { branch: string | null; tip: string | null };
  deleteBranch: boolean;
  /** GitHub 側のブランチも裏で消す頼み（消さないなら null） */
  remote: RemoteDeleteRequest | null;
  downVolumes: boolean;
  dropDbConnections: boolean;
  closeTerminals: boolean;
  /** 頼んだウィンドウ（裏の後片付けの知らせに載せる） */
  windowId: string | null;
  /** 呼ぶ側が付けた片付け中の印（外すのも呼ぶ側） */
  hold: WorkplaceHold;
}

export interface WorktreeRemoval {
  /** いまのワークツリー（本体も。Git の作業場所を持たないプロジェクトなら空） */
  list(project: Project): Promise<GitWorktree[]>;
  /** どれかのプロジェクトの本体のフォルダが、その中にあるか（ワークツリーを本体として登録したもの。消せない）。フォルダが別のものに替わっていれば、記録を外すだけなので false */
  holdsProject(project: Project, worktree: GitWorktree): Promise<boolean>;
  /** そのワークツリーを使っているチャット（同じリポジトリのほかのプロジェクトのものも・アーカイブしたものも） */
  usersOf(worktree: GitWorktree, list: GitWorktree[]): Chat[];
  /** フォルダの様子と、フォルダのあるディスクが見えなければその名前（消すのを断るのと同じ見分け方） */
  folderOf(project: Project, worktree: GitWorktree): Promise<{ folder: FolderState; missing_volume: string | null }>;
  /** 消すと失うもの（ワークツリーのないブランチも。also = 一緒に消すもの） */
  lossOf(project: Project, target: LossTarget, also: AlsoDeleting): Promise<WorktreeLoss>;
  extrasOf(worktree: GitWorktree): RemovalExtras;
  /** そのブランチを元に移る予約をしたチャットの名前（なければ null。あれば、ブランチは消せない） */
  movingFrom(project: Project, branch: string): Promise<string | null>;
  /** 消す（消せなければ投げる。failedMoves = 本体へ戻したが会話を引き継げなかったチャット・branchDeleted = 手元のブランチも消えた・remoteStarted = GitHub 側を消し始めた・warning = 消えたあとにできなかったこと） */
  remove(project: Project, worktree: GitWorktree, opts: PlannedRemovalOptions): Promise<{ failedMoves: FailedMove[]; branchDeleted: boolean; remoteStarted: boolean; warning: string | null }>;
  /** ワークツリーのないブランチを、控えに入れて消す（取り出している作業場所がある・先が seenTip から動いていれば投げる。warning は remove と同じ） */
  removeBranch(project: Project, branch: string, opts: { seenTip: string | null; windowId: string | null }): Promise<{ warning: string | null }>;
  /** 手元のブランチに当たる GitHub 側の相手（なければ null）と、名前の違う追いかけ先 */
  remoteTargetOf: RemoteBranches["targetOf"];
  /** GitHub 側のブランチを消してよいかを GitHub に聞く（投げない） */
  checkRemote: RemoteBranches["check"];
  /** GitHub 側のブランチだけを消す後片付けを始める（済むのは待たない。もう片付けている途中なら CleanupBusy） */
  removeRemote(project: Project, request: RemoteDeleteRequest, windowId: string | null): Promise<void>;
}

export function createWorktreeRemoval(d: {
  remover: WorktreeRemover;
  stores: Pick<WorktreeStores, "worktreeEnvs">;
  branches: BranchRemoveDeps;
  moveBases: Pick<MoveBases, "reservedBy">;
  connectionsIn(folder: string): { id: number; name: string }[];
  terminals(): WorktreeTerminalsPort | null;
  remoteBranches: RemoteBranches;
  cleanups: Pick<WorktreeCleanups, "claim" | "start">;
  steps: CleanupStepDeps;
}): WorktreeRemoval {
  const remoteName = ({ remote, branch }: RemoteBranchTarget) => `${remote}/${branch}`;
  return {
    // 消すかを決めるので、覚えではなくいまの一覧を読む
    list: async (project) => ((await hasGitWorkplace(project)) ? listWorktrees(project.repo_path, { fresh: true }) : []),
    holdsProject: async (project, worktree) => d.remover.users.projectIn(worktree) !== undefined && (await shownFolderState(project.repo_path, worktree.root)) !== "replaced",
    usersOf: (worktree, list) => d.remover.users.chatsIn(worktree, list),
    folderOf: async (project, worktree) => {
      const folder = await shownFolderState(project.repo_path, worktree.root);
      return { folder, missing_volume: folder !== "present" ? await missingVolumeOf(worktree.root) : null };
    },
    lossOf: async (project, target, also) => lossOf(project.repo_path, target, { hasRemote: await hasRemoteIn(project.repo_path), also }),
    extrasOf: (worktree) => ({
      compose_names: d.stores.worktreeEnvs.get(worktree.path)?.compose_names.map((c) => c.name) ?? [],
      db_connections: d.connectionsIn(worktree.path).map(({ id, name }) => ({ id, name })),
      terminals: d.terminals()?.in(worktree.root, null) ?? [],
    }),
    movingFrom: async (project, branch) => (await d.moveBases.reservedBy(project.repo_path, [localRef(branch)]))?.chat ?? null,
    remove: async (project, worktree, opts) => {
      const { failedMoves, outcome, warning } = await d.remover.remove(project, worktree.path, { ...opts, pullMain: false, byChatId: null });
      return { failedMoves, branchDeleted: opts.deleteBranch && outcome.branch !== null && !outcome.branchKept, remoteStarted: outcome.remote !== null, warning };
    },
    removeBranch: async (project, branch, { seenTip, windowId }) => {
      const gone = await removeBranch(d.branches, project, branch, seenTip, null).then(() => null, (e: unknown) => {
        if (e instanceof BranchGoneError) return e;
        throw e;
      });
      // 裏で続けることはないので、ワークツリーを消したときと同じ「消しました」の知らせだけを出す
      d.cleanups.start({ projectId: project.id, path: null, branch, windowId, byChatId: null, trashId: null, keys: [], steps: [] });
      return { warning: gone?.message ?? null };
    },
    remoteTargetOf: (project, branch) => d.remoteBranches.targetOf(project, branch),
    checkRemote: (project, target) => d.remoteBranches.check(project, target),
    removeRemote: async (project, request, windowId) => {
      const { target } = request;
      const keys = [remoteBranchKey(await gitCommonDir(project.repo_path), target)];
      const release = d.cleanups.claim(keys, { kind: "remote_branch", name: remoteName(target) });
      try {
        const steps = cleanupSteps(d.steps, { composeNames: [], removeRemote: () => d.remoteBranches.remove(project, request), pullDir: null, copyTrashId: null });
        d.cleanups.start({ projectId: project.id, path: null, branch: target.branch, windowId, byChatId: null, trashId: null, keys, steps });
      } finally {
        release();
      }
    },
  };
}
