// タスクの機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { TimerHandle } from "@/foundation/core/clock";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";
import type { Project } from "@shared/projects/types";
import { isUnder } from "@shared/foundation/path";
import { chatName } from "@shared/chat/types";
import { isTaskKindPath, TASK_ROOT, taskFolderPath } from "@shared/tasks/names";
import { TASK_NAME_NOTES } from "@shared/tasks/pathNames";
import { numberedFolderOf, relocatedTaskPaths } from "@shared/tasks/relocate";
import type { AiApi } from "@/features/ai/core/index";
import { lineageUpward, type ChatApi } from "@/features/chat/core/index";
import type { NotesApi } from "@/features/notes/core/index";
import type { NotificationsApi } from "@/features/notifications/core/index";
import type { PaletteApi } from "@/features/palette/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import { keepTaskBackups } from "./afterRestore";
import { createTaskService, type TaskNotes } from "./service";
import { taskFixedFolders } from "./folders";
import { createTaskStructure, transferRefusalOf } from "./structure";
import { createTaskEdits } from "./edits";
import { createTaskProposals } from "./proposals";
import { createTaskChats } from "./chats";
import { createTaskClosings, type TaskWorktreesSource } from "./closing/index";
import { createClosingJobs } from "./closing/jobs";
import { createBranchRecorder, type RemovingWorktree } from "./branches/recorder";
import { branchTurnPart } from "./branches/turnPart";
import { createTaskStart } from "./start";
import { createTaskImports } from "./imports";
import { importChatsOf } from "./pending";
import { taskRoutes } from "./routes";
import { createTaskRequestGates } from "./requestGate";
import { createTaskReviewCheck } from "./reviewCheck";
import { createTaskAiViews } from "./aiView";
import { createTaskTurnParts } from "./turnParts";
import { taskAiItems } from "./paletteItems";
import { taskToolGroup } from "./tools";
import { createTurnNotes } from "./turnNotes";
import { createTaskWorkplaceResolver } from "./workplace";
import { createTaskRepoMoves } from "./repoMoves";
import { createTaskGitHubStates, type TaskGitHubSource } from "./githubStates";
import { createTaskGlance } from "./glance";
import { createTaskLocks } from "./locks";
import { watchTaskLocks } from "./lockWatch";
import { createTaskStoppedWork } from "./stoppedWork";
import { taskWaitRoutes } from "./waitRoutes";
// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { hasTasks, movedTaskBackup, moveTaskPaths } from "./folderMove";

/** ほかの機能（assemble 経由の worktrees 削除連携）に出す API */
export interface TasksApi {
  onWorktreeRemoved(projectId: number): void;
  /** ワークツリーを消す直前（使っていたブランチを記録する。投げず、3 秒より長くは待たせない） */
  onBeforeWorktreeRemove(e: RemovingWorktree): Promise<void>;
  /** GitHub の紐づけの状態を聞く関数をつなぐ（github は tasks より下だが、組み立てが両方を作ったときだけつなぐ） */
  provideGitHub(source: TaskGitHubSource): void;
  /** ワークツリーを調べる・消す関数をつなぐ（片付けで使う。つながなければ、ワークツリーは「ない」として動く） */
  provideWorktrees(source: TaskWorktreesSource): void;
}

export interface TasksDeps {
  /** パスの :projectId の引き当てと、ノートの知らせのプロジェクトを引く。本体のフォルダを変えたときの登録先（記録した作業場所の付け替え） */
  projects: Pick<ProjectsApi, "param" | "store" | "afterRepoMove">;
  /** 新しいワークツリーのブランチの名前の案を 1 回だけ聞くプロバイダー */
  ai: Pick<AiApi, "providers">;
  /** ノートのフォルダ（タスクの置き場はその中の `_tasks/`）と、その中のものの操作・作る・移動とゴミ箱への追従・AI に読ませない場所・見つからないノートの探し直し */
  notes: Pick<NotesApi, "dirOf" | "files" | "onCreated" | "onMoved" | "onMovedAcross" | "onTrashed" | "hiddenDirs" | "addRelocator" | "addNameNotes" | "addTransferGuard" | "addFixedFolder" | "addPlanExclusion">;
  /**
   * チャットを読む・知らせ直す店と、アーカイブ・削除（chatRemover）・新しいチャットを作って送る関数・チャットに添えるタスク・送るたびの指示の登録先・送信直前照合ゲート登録先。
   * 作業中（runner）と回答待ち（approvals）はロックを決める
   */
  chat: Pick<ChatApi, "store" | "runner" | "approvals" | "chatRemover" | "startNewChat" | "provideTaskOf" | "provideTaskLinker" | "registerQueueGate" | "addTurnContributor" | "onForget">;
  /** チャットをほかのプロジェクトへ移した（タスクとのつながりを外す）・作業場所を移した（ブランチを記録する） */
  workplaceMove: Pick<WorkplaceMoveApi, "onProjectMoved" | "onMoved">;
  /** 作業の終わりの通知に添える行の登録先（AI が実装後レビュー待ち・実装後レビュー確認・実装後レビュー修正済みへ移したタスク） */
  notifications: Pick<NotificationsApi, "addTurnNote">;
  /** Kickoff の中を探して開く AI のツール（下の palette。「タスク」の画面の 1 件を番号で引くものを登録する） */
  palette: Pick<PaletteApi<Project>, "addAiItems">;
}

/** 外での変更（Finder・AI のシェル）を続けて知らされたとき、置き場を読み直すまで待つ（ミリ秒） */
const RESYNC_MS = 300;

/** タスク（ツールパネルの「タスク」・タスク候補・確かめ）。置き場はノートのフォルダの `_tasks/` で、管理の情報は DB */
export function createTasks(k: Kernel, deps: TasksDeps): CoreFeature<TasksApi> {
  const notes: TaskNotes = { dirOf: deps.notes.dirOf, ...deps.notes.files };
  const projectOf = (id: number) => deps.projects.store.get(id);
  const { store, runner } = deps.chat;
  // 取り込み待ちにつなぐチャット: 名前がその番号で始まり、いまどのタスクにもつながっていないもの（アーカイブしたものも）
  const importChats = (project: Project, numbers: ReadonlySet<number>) =>
    importChatsOf(() => store.chats.list({ projectId: project.id, includeArchived: true }), numbers, (chat) => chats.linkOf(chat)?.task.id ?? null);
  // 芯とチャットのつながりは互いを使う（芯は 1 件の画面と知らせ直しにタスクのチャットを、つながりは芯の店を）。どちらも呼ぶのは作り終えたあと
  // ロック（作業を頼まれたチャットかその子孫が作業中か）。要約・状態の変更・頼むボタン・AI のツールは service.locks で読む
  const locks = createTaskLocks({ chats: store.chats, runner, approvals: deps.chat.approvals });
  const jobs = createClosingJobs((t) => k.bus.publish({ type: "tasks", project_id: t.project_id, number: t.number }), k.clock);
  const workplace = createTaskWorkplaceResolver({
    directChatIdsOf: (taskId) => service.links.directChatIdsOf(taskId),
    chatOf: (id) => store.chats.get(id),
    workplaceMoves: (id) => store.events.workplaceMoves(id),
  });
  const service = createTaskService({
    db: k.db,
    clock: k.clock,
    log: k.log,
    publish: (e) => k.bus.publish(e),
    notes,
    chatsOf: (project, task) => chats.chatsOf(project, task),
    chatsChanged: (project, taskIds, previous) => chats.changed(project, taskIds, previous),
    importChats,
    implWorkplaceOf: (project, task) => workplace.resolve(project, task),
    locks,
    closing: jobs,
  });
  const chats = createTaskChats({
    service,
    chats: store.chats,
    upward: (chat) => lineageUpward(store.chats, chat),
    project: projectOf,
    linked: (chatIds) => chatIds.forEach((id) => void branches.recordChat(id)),
    removeFamily: (action, chat, own) => deps.chat.chatRemover.removeByUser(action, chat, own),
  });
  deps.chat.provideTaskOf((chat) => chats.taskOf(chat));
  // タスクのチャットが使ったワークツリーのブランチの記録（離れたあとも、残ったものを片付けられるように）
  const branches = createBranchRecorder({ service, chats, chatOf: (id) => store.chats.get(id), projectOf, projects: () => deps.projects.store.list(), log: k.log });
  deps.chat.addTurnContributor(branchTurnPart(branches));
  deps.workplaceMove.onMoved(branches.recordMoved);
  // タスクの「＋」で始めた新しいチャット（チャットのルートの task_number）は、作る前にタスクを確かめ、最初の作業の前に人がつないだことにする
  deps.chat.provideTaskLinker({
    check: (project, number) => jobs.refuse(service.require(project, number).id),
    link: (project, number, chatId) => chats.link(project, number, chatId, "user", false),
  });
  deps.workplaceMove.onProjectMoved((moved) => chats.projectMoved(moved));
  // 本体のフォルダを変えたら、記録した作業場所をチャットと同じ表で付け替える（ノートのフォルダも一緒に変わることがあるので、変えたあとのプロジェクトで控えを書く）
  const repoMoves = createTaskRepoMoves({ db: k.db, service });
  deps.projects.afterRepoMove((before, moves) => repoMoves(projectOf(before.id) ?? before, moves));
  const structure = createTaskStructure({ service, notes, log: k.log, project: projectOf, chatIdsOf: chats.chatIdsOf, republishChats: chats.republish, recordBranches: branches.recordTask });
  // 作業を頼まれたチャットが入れ替わった・人と外の AI が青の状態から移したときの止まった作業の取り消し（人が移したら、前の作業を頼まれたチャットと取り消したチャットの次の実行に知らせを添える）
  const stoppedWork = createTaskStoppedWork({ db: k.db, chats: store.chats, runner, note: (chatId, taskId, text) => turnParts.noteMoved(chatId, taskId, text), log: k.log });
  const names = {
    chatTitle: (id: number) => {
      const chat = store.chats.get(id);
      return chat ? chatName(chat, "ui") : null;
    },
    projectName: (id: number) => projectOf(id)?.name ?? null,
  };
  const edits = createTaskEdits(service, k.clock, names, stoppedWork);
  let worktrees: TaskWorktreesSource | null = null;
  const closings = createTaskClosings({ service, chats, chatStore: store.chats, edits, runner, worktrees: () => worktrees, projectOf });
  const proposals = createTaskProposals(service, edits, { relinkChat: chats.relinkChat, relinkApplies: chats.relinkApplies });
  // 頼むボタンの依頼の印を、送る直前に照らし合わせる（古い依頼は送信待ちから外す。実装後レビューは、つながりと作業場所も）
  const reviewCheck = createTaskReviewCheck({ service, chats, workplace });
  for (const gate of createTaskRequestGates({ projectOf, service, review: reviewCheck, edits })) deps.chat.registerQueueGate(gate);
  // 1 件の画面のボタンで頼む（頼み方・新しいチャットで始める・既存チャットへレビュー依頼）
  const start = createTaskStart({
    db: k.db,
    log: k.log,
    publish: (e) => k.bus.publish(e),
    service,
    branchSettings: service.branchSettings,
    chats,
    edits,
    startChat: deps.chat.startNewChat,
    chatOf: (chatId) => store.chats.get(chatId),
    sendChat: (chatId, text, extra) =>
      runner.message(
        chatId,
        { text, options: extra?.options ?? {}, attachments: [], when: "later" },
        { ...(extra?.gate ? { gate: extra.gate } : {}), ...(extra?.queueBehindExisting ? { queueBehindExisting: true } : {}) },
      ),
    implWorkplace: (project, task) => workplace.resolve(project, task, { fresh: true }),
    verifyReview: (project, number, chat) => reviewCheck.verify(project, number, chat, "ask"),
    providers: deps.ai.providers,
    visible: (project) => views.visible(project),
  });
  // 取り込み待ちのフォルダを取り込む（人が押したときだけ）
  const imports = createTaskImports({
    service,
    notes,
    log: k.log,
    chats,
    importChats,
    chatOf: (id) => store.chats.get(id),
    recordBranches: branches.recordTask,
    renameChat: (id, title) => void store.chats.update(id, { title }),
  });
  // GitHub の紐づけの状態（GitHub に聞いた PR・Issue の要約。覚えはメモリだけ）
  const githubStates = createTaskGitHubStates(k.clock);
  // AI に渡すタスクの中身（指示に添える文脈と AI のツールで同じ）。AI に見せないノートの場所を指すものは渡さない
  const views = createTaskAiViews({ service, notesDir: deps.notes.dirOf, hiddenDirs: deps.notes.hiddenDirs, chats: store.chats, projects: store.projects, github: githubStates, implWorkplace: (project, task) => workplace.resolve(project, task, { fresh: false }) });
  // AI の画面を開くツールに、「タスク」の画面の 1 件を番号で引くものを渡す
  deps.palette.addAiItems(taskAiItems({ service, views }));
  const turnParts = createTaskTurnParts({ service, chats, views, projectName: (id) => projectOf(id)?.name ?? null, log: k.log });
  deps.chat.addTurnContributor(turnParts.contributor);
  // AI が人の番・完了・取消へ移したタスクと、ステップ作成で書いたステップを、その作業が終わった通知に添える
  const turnNotes = createTurnNotes((projectId, number) => service.tasks.get(projectId, number)?.state ?? null);
  deps.notifications.addTurnNote((chatId) => turnNotes.noteOf(chatId));
  deps.chat.onForget((chatId) => {
    turnParts.forget(chatId);
    turnNotes.forget(chatId);
    chats.forgotten(chatId);
  });
  // ノートの操作で作った・動かした・ゴミ箱へ入れたもの（タスク候補・タスクのフォルダ・参考資料のノート）に付いていく
  deps.notes.onCreated((e) => structure.noteCreated(e));
  deps.notes.onMoved((e) => structure.noteMoved(e));
  deps.notes.onMovedAcross((e) => structure.noteMovedAcross(e));
  deps.notes.onTrashed((e) => structure.noteTrashed(e));
  // タスクの置き場とタスク候補は、名前で探すので動かさせない。AI のノートの整理案には、仕様書・設計・レビューのファイルを入れない
  for (const folder of taskFixedFolders((project) => service.tasks.list(project.id).map((t) => taskFolderPath(t.folder)))) deps.notes.addFixedFolder(folder);
  deps.notes.addPlanExclusion(isTaskKindPath);
  // 利用者は画面の名前（「_仕様レビュー」など）で頼むので、本当の名前を AI に伝える
  deps.notes.addNameNotes(TASK_NAME_NOTES);
  // 番号付きのタスクのフォルダは、ほかのプロジェクトへ移さない（タスク候補は移せる）
  deps.notes.addTransferGuard((source, from, target) => transferRefusalOf(from, source, target));
  // 見つからないノートのパスに番号付きのフォルダがあれば、同じ番号のタスクのいまのフォルダで探し直す（外で名前を変えた直後でも当たるよう、読み直してから）。
  // 番号のないパスも、前の Kickoff の名前（タスク候補など）ならいまの名前で探す
  deps.notes.addRelocator(async (project, path) => {
    const numbered = numberedFolderOf(path) !== null;
    if (numbered) await service.sync(project);
    return { reason: numbered ? "同じ番号のタスクのフォルダ" : "名前の変わったタスクの置き場", paths: relocatedTaskPaths(path, (number) => service.tasks.get(project.id, number)?.folder ?? null) };
  });
  // Kickoff の外（Finder・AI のシェル）でタスクの置き場が変わったら、読み直してフォルダの名前を覚え直す（続けて届く知らせはまとめる）
  const timers = new Map<number, TimerHandle>();
  const stopFollowing = k.bus.subscribe((event) => {
    if (event.type !== "notes" || (event.area !== undefined && event.area !== "notes")) return;
    if (event.path !== null && !isUnder(event.path, TASK_ROOT)) return;
    const projectId = event.project_id;
    k.clock.clearTimeout(timers.get(projectId));
    timers.set(
      projectId,
      k.clock.setTimeout(() => {
        timers.delete(projectId);
        const project = projectOf(projectId);
        // タスク候補が増えた・減ったなどは、フォルダの名前の覚え直しがなくても画面に取り直させる
        if (project)
          void service
            .sync(project)
            .then(() => service.changed(project, null))
            .catch((err) => k.log.warn("タスクの置き場を読み直せませんでした", err));
      }, RESYNC_MS),
    );
  });
  // 作業中・回答待ち・送信待ち・再開の待ちが変わって、ロック・止まり方・片付けの知らせのどれかが変わったタスクの要約を送り直す
  const stopLockWatch = watchTaskLocks({
    subscribe: (fn) => k.bus.subscribe(fn),
    publish: (e) => k.bus.publish(e),
    watchedRows: () => service.tasks.watched(),
    glanceOf: createTaskGlance({ locks, service, chats, projectOf }),
    log: k.log,
  });
  return {
    name: "tasks",
    api: {
      onWorktreeRemoved: (projectId: number) => {
        const project = projectOf(projectId);
        if (!project) return;
        forgetWorktrees(project.repo_path);
        // 開いているタスク詳細に、実装した作業場所とレビュー先を取り直させる
        service.changed(project, null);
      },
      onBeforeWorktreeRemove: branches.recordRemoving,
      provideGitHub: (source) => githubStates.provide(source),
      provideWorktrees: (source) => void (worktrees = source),
    },
    routes: [taskRoutes({ projectParam: deps.projects.param, service, structure, edits, proposals, chats, start, imports, githubStates, closings, branches }), taskWaitRoutes({ projectParam: deps.projects.param, service, edits })],
    aiTools: [
      taskToolGroup({
        store,
        service,
        structure,
        edits,
        proposals,
        chats,
        views,
        github: githubStates,
        turnNotes,
        implWorkplace: (project, task) => workplace.resolve(project, task, { fresh: true }),
      }),
    ],
    afterRestore: (ctx) => keepTaskBackups(service, [...deps.projects.store.list(), ...deps.projects.store.trashed()], ctx),
    // 途中で終えると、消えたのに状態も結果も残らない片付けを待つ
    lingering: jobs.lingering,
    // DB にあるタスクの前の版の控えを、いまの版に書き直す（前の版の読み替えに頼る控えを残さない）
    start: () => {
      for (const project of deps.projects.store.list())
        void service
          .refreshBackups(project)
          .catch((err: unknown) => k.log.warn("タスクの控えを書き直せませんでした", err));
      void branches.catchUp();
    },
    stop: () => {
      branches.stop();
      stopFollowing();
      stopLockWatch();
      for (const t of timers.values()) k.clock.clearTimeout(t);
      timers.clear();
    },
  };
}
