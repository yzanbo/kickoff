// ワークツリーの機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";
import type { AiApi } from "@/features/ai/core/index";
import type { Project } from "@shared/projects/types";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { DockerApi } from "@/features/docker/core/index";
import type { GitApi } from "@/features/git/core/index";
import type { StorageApi } from "@/features/storage/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { ChatRunner, ChatRunPort, MoveBases, TurnContributor, ChatStoreDeps } from "@/features/chat/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import { AiWorktreeFinish } from "./aiFinish";
import { AllChangesCounter } from "./allChanges";
import { WorktreeBaseStatuses } from "./bases/facts";
import { WorktreeBasePulls } from "./bases/pulls";
import { WorktreeBaseRecords } from "./bases/record";
import { registerBranchTrash } from "./branchTrash";
import { WorktreeCleanups } from "./cleanup";
import { resumeTrashCopies } from "./cleanupSteps";
import { isCarriedDir } from "./create";
import { createWorktreeStores, type WorktreeStores } from "./db/stores";
import { isWorktreeEnvFile } from "./env/files";
import { WorktreeEnvService } from "./env/service";
import { createWorktreeEvents, type WorktreeEvents } from "./events";
import { HeadWatch, unwatchedProject } from "./headWatch";
import type { MergeCheck } from "./inspect";
import { RemoteBranches } from "./remoteBranches";
import { WorktreeRemover } from "./remove";
import type { WorktreeTerminalsPort } from "./removeTypes";
import { worktreeRoutes } from "./routes/worktrees";
import { allChangesRoutes } from "./routes/allChanges";
import { cleanupRoutes } from "./routes/cleanups";
import { createWorktreeRemoval, type WorktreeRemoval } from "./removal";
import { WorktreeService } from "./service";
import { worktreeStorageSource, type TasksOfWorktree } from "./storage/storageSource";
import { worktreeToolGroup, worktreeTurnParts } from "./tools";
import { registerWorktreeTrash } from "./trash";
import { externalPlacesOf } from "./trashCopy";
import type { LinkedRemote } from "./bases/refs";

export type { WorktreeEnvService } from "./env/service";
export type { AiWorktreeFinish } from "./aiFinish";
export type { MergeCheck } from "./inspect";
export type { BasePull } from "./bases/pulls";
export type { LinkedRemote };
export type { RemoteBranchAnswer, RemoteBranchPort } from "./remoteBranches";
export type { WorktreeCleanups } from "./cleanup";
export type { WorktreeTerminalsPort } from "./removeTypes";
export type { TasksOfWorktree } from "./storage/storageSource";
export { createWorktreeStores, type WorktreeStores } from "./db/stores";

export interface WorktreesDeps {
  /** 使用容量の登録先 */
  storage: StorageApi;
  trash: TrashApi;
  /** ルートの :projectId の引き当て */
  projects: Pick<ProjectsApi, "param">;
  /** ブランチの名前の案を AI に聞く */
  ai: AiApi;
  /** 後片付けで本体を最新にする・ブランチを消すのを自動のフェッチとぶつけない・ブランチの名前が変わったら元の記録も直す */
  git: Pick<GitApi, "pull" | "withRepoLock" | "onBranchRenamed">;
  /** compose の関数と待っているソケット（実行環境・後始末） */
  docker: Pick<DockerApi, "compose" | "portProbe">;
  /** 作業中か・送信待ち・作業場所を移す・実行に足すもの（PORT）を登録する */
  chat: { runner: ChatRunPort & Pick<ChatRunner, "dropWaiting">; moveBases: MoveBases; store: Pick<ChatStoreDeps, "chats" | "events" | "projects">; addTurnContributor(c: TurnContributor): void };
  /** 片付けたワークツリーのチャットを本体へ移す */
  workplaceMove: Pick<WorkplaceMoveApi, "move">;
}

export interface WorktreesEnv {
  /** 開発版か（製品版と同じプロジェクトを使うので、使用容量の画面で消す前に添える） */
  devApp: boolean;
}

export interface WorktreesApi extends Pick<WorktreeEvents, "onBeforeRemove" | "onRemoving" | "onRemoved" | "onChanged"> {
  /** ワークツリーを作る（新しく作ったときだけ実行環境を整える。PR の取り出しが使う） */
  create: WorktreeService["create"];
  /** 実行環境（ポートの範囲・Docker の組の名前。チャットの AI とターミナルには PORT を渡す） */
  envs: WorktreeEnvService;
  /** AI の finish_worktree（確かめ・予約。消すのは画面の「消す」と同じ手順） */
  aiFinish: AiWorktreeFinish;
  /** 表の店（実行環境と色。ポートの範囲の持ち主を ports が読む） */
  stores: WorktreeStores;
  /** 消したあと裏で続ける後片付け（テストが手順を足して待つ・打ち切るのを試す。github がスマホで頼んだ片付けの済むのを待つ） */
  cleanups: WorktreeCleanups;
  /** ワークツリーを消す（画面の「消す」と同じ手順。github がスマホで頼んだ片付けで呼ぶ） */
  remove: WorktreeRemover["remove"];
  /** ほかの機能が、自分の片付けの中でワークツリーも消す（調べる・印を付けたまま消す） */
  removal: WorktreeRemoval;
  /** 取り込み済みかの Git の外の見分けを足す（github がマージ済みの PR を登録する） */
  mergeChecks: { register(check: MergeCheck): () => void };
  /** 元のブランチの PR（探す元のブランチを渡し、github が見つけたマージ済みの PR を受けて覚える） */
  bases: Pick<WorktreeBasePulls, "watched" | "merged">;
  /** PR の連携先のリモートの名前を聞く関数（github が登録する。マージ先のいちばん新しいコミットを、そのリモートでも探す） */
  useLinkedRemote(fn: (project: Project) => Promise<LinkedRemote | null>): void;
  /** GitHub 側のブランチを消してよいかの確かめ（聞く関数は github が登録する。登録がなければ「確かめられない」） */
  remoteBranches: Pick<RemoteBranches, "provide" | "targetOf" | "check">;
  /** ワークツリーの DB から作った接続を引く関数（database が登録する。消す確認の「この接続も消す」） */
  useDbConnections(fn: (folder: string) => { id: number; name: string }[]): void;
  /** そのフォルダの内蔵ターミナルを数える・止める関数を受ける（terminal が createTerminal の中で登録する。消す前の確かめと「開いているターミナルも閉じる」） */
  provideTerminals(port: WorktreeTerminalsPort): void;
  /** ワークツリーにつながるタスクを答える関数を受ける（使用容量の一覧の分け方。タスクは上の機能なので、組み立てがつなぐ） */
  provideTasks(fn: TasksOfWorktree): void;
}

/** ワークツリー（作る・一覧・実行環境・後始末と、ブランチの切り替え・コミット・プッシュ・ワークツリーの足し引きの見張り・全変更の数） */
export function createWorktrees(k: Kernel, deps: WorktreesDeps, env: WorktreesEnv): CoreFeature<WorktreesApi> {
  // ワークツリーの実行環境（ワークツリーを作ったときにポートの範囲と組の名前を割り当てる）
  const stores = createWorktreeStores(k.db);
  const { projects, chats, events } = deps.chat.store;
  const { moveBases } = deps.chat;
  const envs = new WorktreeEnvService(stores, deps.docker);
  // 新しいブランチを何から作ったかの記録
  const bases = new WorktreeBaseRecords(stores.worktreeBases);
  deps.git.onBranchRenamed((dir, from, to) => bases.renamed(dir, from, to));
  deps.git.onBranchRenamed((dir, from, to) => moveBases.renamed(dir, from, to));
  // ブランチを替えた・ワークツリーを足した消したら、一覧の覚えを捨ててから知らせる（画面が取り直す）
  const changed = (project_id: number) => k.bus.publish({ type: "worktrees_changed", project_id });
  const headWatch = new HeadWatch((project_id) => {
    const project = projects.get(project_id);
    if (project) forgetWorktrees(project.repo_path);
    changed(project_id);
  });
  // 消した・アーカイブしたプロジェクトは見張りを外す
  const stopUnwatch = k.bus.subscribe((event) => {
    const id = unwatchedProject(event);
    if (id !== null) headWatch.unwatch(id);
  });
  let linkedRemoteOf: (project: Project) => Promise<LinkedRemote | null> = async () => null;
  const linkedRemote = (project: Project) => linkedRemoteOf(project);
  const service = new WorktreeService({ store: { ...stores, chats }, envs, bases, baseStatuses: new WorktreeBaseStatuses({ records: bases, linkedRemote }), headWatch, changed, runner: deps.chat.runner, providers: deps.ai.providers });
  const create = service.create.bind(service);
  const basePulls = new WorktreeBasePulls({
    store: stores.worktreeBases,
    records: bases,
    projectOf: (projectId) => projects.get(projectId),
    linkedRemote,
    changed,
  });
  // 全変更の数（HEAD の見張りは画面の一覧と同じに合わせる）
  const counter = new AllChangesCounter({ list: (project) => service.places(project) });
  // 消す（消す前の確かめ・フォルダごとゴミ箱に 3 日・チャットを本体へ・実行環境を空ける）と、AI の後始末（ワークツリー自身のチャットからは予約）
  const worktreeEvents = createWorktreeEvents();
  const mergeChecks: MergeCheck[] = [];
  // 消したあと裏で続ける後片付け（できなかったことは頼んだ AI のチャットのお知らせにも残す）
  let terminalPort: WorktreeTerminalsPort | null = null;
  const terminals = () => terminalPort;
  const remoteBranches = new RemoteBranches({ workplace: k.workplace, moveBases });
  const cleanups = new WorktreeCleanups({ publish: (e) => k.bus.publish(e), leftovers: stores.cleanupLeftovers, clock: k.clock, notice: (chatId, message) => void events.add(chatId, { type: "notice", message }), finished: () => deps.chat.runner.retryTurnEnds() });
  const steps = { envs, pull: deps.git.pull, trashBin: deps.trash };
  const remover = new WorktreeRemover({
    ...steps,
    store: { ...stores, projects, chats },
    runner: deps.chat.runner,
    moveBases,
    moveWorkplace: deps.workplaceMove.move,
    cleanups,
    withRepoLock: deps.git.withRepoLock,
    compose: deps.docker.compose,
    terminals,
    workplace: k.workplace,
    remoteBranches,
    mergeChecks,
    events: worktreeEvents,
  });
  const aiFinish = new AiWorktreeFinish({ store: { projects, chats, events }, runner: deps.chat.runner, remover, moveBases, remoteBranches });
  // ゴミ箱から戻す: フォルダと git の管理フォルダを元の場所へ戻す（前の形の件は控えから作り直す）。3 日たったら控えの参照を消す
  registerWorktreeTrash(deps.trash, { projects, create, events: worktreeEvents, cleanups, clock: k.clock, withRepoLock: deps.git.withRepoLock, publish: (e) => k.bus.publish(e) });
  registerBranchTrash(deps.trash, { projects, withRepoLock: deps.git.withRepoLock });
  // 控えに戻すと、外付けの隠しフォルダにあるワークツリーは覚え書きがなくなり、どこにも出なくなる（大きいので動かさず、場所を知らせる）
  deps.trash.repairSources.addOutside({
    dirs: () => externalPlacesOf([...projects.list(), ...projects.trashed()]),
    text: "控えを取ったあとに消したワークツリーが、外付けのディスクの隠しフォルダに残っています。",
  });
  // ワークツリーを作る人（新しいチャット・AI の create_chat・作業場所の移動が、作業場所の土台から呼ぶ。作ったら実行環境を整える）
  k.workplace.provideCreator({
    createWorktree: async (target, branch, origin, making) => {
      const project = projects.get(target.projectId);
      if (!project) throw new NotFound("プロジェクトが見つかりません");
      const { worktree, base, how } = await create(project, branch, { ...origin, making });
      if (!worktree) throw new Conflict(`ワークツリー（${branch}）を作れませんでした`);
      return { folder: worktree.path, base, how };
    },
    writes: (file, env) => isCarriedDir(file) || (env && isWorktreeEnvFile(file)),
  });
  // 作業場所がポートの範囲を持つワークツリーなら、AI に PORT を渡す
  deps.chat.addTurnContributor(worktreeTurnParts(envs));
  let connectionsIn: (folder: string) => { id: number; name: string }[] = () => [];
  const removal = createWorktreeRemoval({ remover, stores, branches: { trashBin: deps.trash, withRepoLock: deps.git.withRepoLock, mergeChecks, events: worktreeEvents, moveBases }, moveBases, connectionsIn: (folder) => connectionsIn(folder), terminals, remoteBranches, cleanups, steps });
  let tasksOf: TasksOfWorktree = () => [];
  deps.storage.register(
    worktreeStorageSource({ projects, chats, remover, moveBases, runner: deps.chat.runner, trashBin: deps.trash, devApp: env.devApp, making: (root) => service.making(root), extrasOf: removal.extrasOf, tasksOf: (e) => tasksOf(e) }),
  );
  return {
    name: "worktrees",
    api: {
      create,
      envs,
      aiFinish,
      stores,
      cleanups,
      remove: (project, folder, opts) => remover.remove(project, folder, opts),
      removal,
      onBeforeRemove: worktreeEvents.onBeforeRemove,
      onRemoving: worktreeEvents.onRemoving,
      onRemoved: worktreeEvents.onRemoved,
      onChanged: worktreeEvents.onChanged,
      mergeChecks: {
        register: (check) => {
          mergeChecks.push(check);
          return () => void mergeChecks.splice(mergeChecks.indexOf(check), 1);
        },
      },
      bases: basePulls,
      useLinkedRemote: (fn) => void (linkedRemoteOf = fn),
      remoteBranches,
      useDbConnections: (fn) => void (connectionsIn = fn),
      provideTerminals: (port) => void (terminalPort = port),
      provideTasks: (fn) => void (tasksOf = fn),
    },
    aiTools: [worktreeToolGroup(aiFinish)],
    routes: [
      worktreeRoutes({ projectParam: deps.projects.param, service, remover, moveBases, connectionsIn: (folder) => connectionsIn(folder), terminals }),
      cleanupRoutes({ cleanups, leftovers: stores.cleanupLeftovers }),
      allChangesRoutes({ store: { projects }, counter }),
    ],
    // 終わるときは動いている後片付けを待つ（上限まで。打ち切ったら、できなかった手順を表に残す）
    lingering: { count: () => cleanups.count(), settle: () => cleanups.settle().then(() => undefined) },
    // 前の終了で打ち切った・落ちた外付けからの写しの続き
    start: () => resumeTrashCopies(deps.trash, cleanups),
    stop: () => {
      stopUnwatch();
      headWatch.close();
    },
  };
}
