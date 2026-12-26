// 機能の組み立て: 機能を下の層から作って並べる（本物の起動 startCore.ts とテストの createTestCore が同じものを通る）。並べた順に作って始め、先に止める機能（stopPhase）のあとは逆の順に止める。
// テストは機能を名前で絞れる（その機能と、作るのに要る下の機能だけを作る）
import { beforeQuitCount, lingeringCount, type AssembledCore, type CoreFeature, type FeatureName } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { createSettings } from "@/features/settings/core/index";
import { createPalette } from "@/features/palette/core/index";
import { createStorage, type StorageApi } from "@/features/storage/core/index";
import { createTrash, type TrashApi } from "@/features/trash/core/index";
import { createProjects } from "@/features/projects/core/index";
import { createGroups } from "@/features/groups/core/index";
import { createSnippets } from "@/features/snippets/core/index";
import { createAi, type AiApi } from "@/features/ai/core/index";
import { createAttachments, type UploadStore } from "@/features/attachments/core/index";
import { createUpdates } from "@/features/updates/core/index";
import { createUserView, type UserViewRegistry } from "@/features/userView/core/index";
import { createNotifications, type NotificationsApi } from "@/features/notifications/core/index";
import { createVoice } from "@/features/voice/core/index";
import { createMeetingRecording } from "@/features/meetingRecording/core/index";
import { createDevices, type DevicesApi } from "@/features/devices/core/index";
import { createChat, type ChatApi } from "@/features/chat/core/index";
import { createGuard } from "@/features/guard/core/index";
import { createCompact } from "@/features/compact/core/index";
import { createProviderHandoffs, createProviderSwitch } from "@/features/providerSwitch/core/index";
import { createSubagents } from "@/features/subagents/core/index";
import { createChildChats } from "@/features/childChats/core/index";
import { createWorkplaceMove, type WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import { createQueue } from "@/features/queue/core/index";
import { createDbBackup } from "@/features/dbBackup/core/index";
import { createFolderMove } from "@/features/folderMove/core/index";
import { createChatExpiry } from "@/features/chatExpiry/core/index";
import { createProjectTrust } from "@/features/projectTrust/core/index";
import { createFiles } from "@/features/files/core/index";
import { createAiConfig } from "@/features/aiConfig/core/index";
import { createGit } from "@/features/git/core/index";
import { createDocker, type DockerApi, type DockerParts } from "@/features/docker/core/index";
import { createWorktrees, type WorktreesApi } from "@/features/worktrees/core/index";
import { createGitHub, type GitHubApi } from "@/features/github/core/index";
import { createTerminal, type TerminalApi } from "@/features/terminal/core/index";
import { createPorts } from "@/features/ports/core/index";
import { createVisuals } from "@/features/visuals/core/index";
import { createRemoteImages } from "@/features/remoteImages/core/index";
import { createNotes, projectNoteFolder, type NotesApi } from "@/features/notes/core/index";
import { createTasks, type TasksApi } from "@/features/tasks/core/index";
import { createDatabase } from "@/features/database/core/index";
import { createBrowser } from "@/features/browser/core/index";
import { deviceEventTypes } from "@shared/foundation/contract";
import type { Project } from "@shared/projects/types";
import { ALL_EVENT_TABLES } from "@/app/shared/contracts";
import { PALETTE_NAMES } from "@/app/shared/paletteNames";
import type { CorePrepared } from "./prepare";
import type { CoreEnv } from "./types";
import { SETTING_SCHEMAS } from "./settings";

/** 並べた機能と、起動したコアの API（Core）・テストに出すもの */
export interface AppAssembly extends AssembledCore {
  /** 機能の API（テストが中のサービスを見る） */
  apis: {
    storage: StorageApi;
    trash: TrashApi;
    ai: AiApi;
    uploads: UploadStore;
    userViews: UserViewRegistry;
    devices: DevicesApi;
    notifications: NotificationsApi;
    chat: ChatApi;
    docker: DockerApi & { parts: DockerParts };
    worktrees: WorktreesApi;
    github: GitHubApi;
    notes: NotesApi;
    workplaceMove: WorkplaceMoveApi;
    tasks: TasksApi;
  };
  runningChats(): { id: number; title: string }[];
  /** 終わるときに待つ裏の仕事の数（メインが終了の上限を延ばすかを決める） */
  lingeringWork(): number;
  /** 利用者が終えるときに、済むまで待つ仕事の残りの数 */
  workBeforeQuit(): number;
  /** 終えるのを待つ間（on）はチャットの作業を止めておく */
  pauseForQuit(on: boolean): void;
  awakeNeeds(): { running: number; mobileEnabled: boolean };
  terminals: TerminalApi;
}

/** 端末の SSE に届ける知らせの種類（機能の表の access） */
const deviceTypes = deviceEventTypes(ALL_EVENT_TABLES);

/** 機能を作る関数（初めて呼んだときに作る。作ったかは built） */
interface Slot<T> {
  (): T;
  readonly label: string;
  readonly built: boolean;
}

function slot<T>(label: string, make: () => T): Slot<T> {
  let value: T | undefined;
  let built = false;
  const get = () => {
    if (!built) {
      value = make();
      built = true;
    }
    return value as T;
  };
  return Object.defineProperties(get, { label: { value: label }, built: { get: () => built } }) as Slot<T>;
}

/** 作ってある機能（下の機能が、あとで作る上の機能を呼ばれたときに引く所。絞って組み立てたテストで作っていなければ落とす） */
function existing<T>(s: Slot<T>): T {
  if (!s.built) throw new Error(`機能 ${s.label} を組み立てていません（テストなら createTestCore の features に足す）`);
  return s();
}

/**
 * 機能を作って並べる（待つものは prepareCore で先に済ませる。テストの偽物は何も待たない）。
 * only を渡すと、その機能と作るのに要る機能だけを作る（テストだけ。省けば全部を本物と同じ順に作る）
 */
export function assembleCore(k: Kernel, env: CoreEnv, prepared: CorePrepared = { relay: null }, only?: readonly FeatureName[]): AppAssembly {
  const settings = slot("settings", () => createSettings(k, { schemas: SETTING_SCHEMAS }));
  // Kickoff の中を探して開く AI のツール（チャットの所と画面の中の 1 件は、上の機能が作るときに登録する。所にはチャットのプロジェクトを入れて渡す）
  const palette = slot("palette", () => createPalette<Project>({ names: PALETTE_NAMES }));
  // 使用容量（種類ごとの測り方・消し方は、データを持つ機能が作るときに登録する）
  const storage = slot("storage", () => createStorage(k, env.storage));
  // 下の機能があとで作る上の機能の店を読む所は、呼ばれたときに引く関数を渡す（仮の関数。作る順は止める順も決めるので変えない）
  const trash: Slot<ReturnType<typeof createTrash>> = slot("trash", () => createTrash(k, { storage: storage().api, projects: () => existing(projects).api.store }, env.trash));
  const projects: Slot<ReturnType<typeof createProjects>> = slot("projects", () => createProjects(k, { trash: trash().api, palette: palette().api, noteFolderName: projectNoteFolder }));
  const groups = slot("groups", () => createGroups(k, { projects: projects().api }));
  const ai = slot("ai", () => createAi(k, { projects: projects().api, storage: storage().api }, { ...env.ai, secretCipher: env.secretCipher }));
  const attachments: Slot<ReturnType<typeof createAttachments>> = slot("attachments", () => createAttachments(k, { storage: storage().api, trash: trash().api, chatStore: () => existing(chat).api.store }, env.attachments));
  const snippets: Slot<ReturnType<typeof createSnippets>> = slot("snippets", () => createSnippets(k, { projects: projects().api, chatOf: (chatId) => existing(chat).api.store.chats.get(chatId) }));
  const notifications: Slot<ReturnType<typeof createNotifications>> = slot("notifications", () => createNotifications(k, { chatStore: () => existing(chat).api.store, approvals: () => existing(chat).api.approvals, projects: projects().api.store, projectGroups: projects().api.groups }, env.notifications));
  const voice = slot("voice", () => createVoice(k, { storage: storage().api }, { speech: env.platformParts.speech, ...env.voice }));
  const devices = slot("devices", () => createDevices(k, { notifications: notifications().api }, { tailscaleCli: env.platformParts.tailscaleCli, ...env.devices }));
  const { trashCommandFile } = prepared;
  // AI を替えたあとの引き継ぎ（providerSwitch の表。起動したときの確かめが chat を作る中で読むので、chat の前に作って両方に渡す）
  const providerHandoffs = slot("providerSwitch", () => createProviderHandoffs(k.db));
  const chat: Slot<ReturnType<typeof createChat>> = slot("chat", () =>
    createChat(k, { storage: storage().api, trash: trash().api, projects: projects().api, groups: groups().api, snippets: snippets().api.store, ai: ai().api, attachments: attachments().api.forChat, providerHandoff: providerHandoffs().port, aiTools: () => features.flatMap((f) => f.aiTools ?? []), palette: palette().api }, { ...env.chat, recoveredReason: env.recoveredReason, trashCommandFile, mcpBaseUrl: env.mcpBaseUrl }),
  );
  // 利用者が見ているもの（並びは通知の前のまま。送ったときの様子をチャットの送る関数から受けるので、チャットのあとに作る）
  const userView = slot("userView", () => createUserView({ chat: chat().api }));
  // ここからはチャットの上の機能
  const guard = slot("guard", () => createGuard({ trash: trash().api, ai: ai().api, chat: chat().api }, { sandbox: env.guard.sandbox, rules: env.platformParts.agentSandbox, diagnostics: env.platformParts.sandboxDiagnostics, relay: prepared.relay, trashCommandFile, self: env.guard.self, storeDir: k.paths.dataDir }));
  const compact = slot("compact", () => createCompact({ chat: chat().api }));
  const subagents = slot("subagents", () => createSubagents({ chat: chat().api }));
  const childChats = slot("childChats", () => createChildChats(k, { chat: chat().api, ai: ai().api, uploads: attachments().api.uploads, workplace: k.workplace }));
  const visuals = slot("visuals", () => createVisuals({ chat: chat().api }));
  const remoteImages = slot("remoteImages", () => createRemoteImages(k, { storage: storage().api, chat: chat().api, childChats: childChats().api, projects: projects().api }, env.remoteImages));
  const providerSwitch = slot("providerSwitch", () => createProviderSwitch(k, { chat: chat().api, uploads: attachments().api.uploads, providerHandoffs: providerHandoffs() }));
  const workplaceMove = slot("workplaceMove", () => createWorkplaceMove(k, { chat: chat().api, ai: ai().api, projects: projects().api, uploads: attachments().api.uploads, trash: trash().api }));
  const queue = slot("queue", () => createQueue({ chat: chat().api }));
  const projectTrust = slot("projectTrust", () => createProjectTrust(k, { projects: projects().api, ai: ai().api, chat: chat().api }));
  // タスクにつながるかは、判定のたびに chat を通して引く（tasks はあとで作るので、始めるのは全部を作り終えてから）
  const chatExpiry = slot("chatExpiry", () => createChatExpiry(k, { chat: chat().api }));
  const files = slot("files", () => createFiles(k, { trash: trash().api, projects: projects().api, chat: chat().api }));
  const aiConfig = slot("aiConfig", () => {
    const feature = createAiConfig(k, { projects: projects().api, ai: ai().api, chat: chat().api, trash: trash().api, projectTrust: projectTrust().api }, env.aiConfig);
    // 「ファイル」のタブから AI の設定ファイルを保存したときも同じ写しを取る
    files().api.addBeforeWrite((dir, file) => feature.api.beforeProjectFileWrite(dir, file));
    return feature;
  });
  const git = slot("git", () => createGit(k, { projects: projects().api, chat: chat().api, trash: trash().api, palette: palette().api }));
  const docker = slot("docker", () => createDocker(k, { projects: projects().api, guard: guard().api, palette: palette().api }, { engine: env.platformParts.dockerEngine, ...env.docker }));
  const worktrees = slot("worktrees", () => createWorktrees(k, { storage: storage().api, trash: trash().api, projects: projects().api, ai: ai().api, git: git().api, docker: docker().api, chat: chat().api, workplaceMove: workplaceMove().api }, env.worktrees));
  const github = slot("github", () => createGitHub(k, { git: git().api, worktrees: worktrees().api, projects: projects().api, chat: chat().api, notifications: notifications().api, palette: palette().api }, env.github));
  const notes = slot("notes", () => createNotes(k, { storage: storage().api, settings: settings().api, trash: trash().api, projects: projects().api, ai: ai().api, chat: chat().api, attachments: attachments().api, workplaceMove: workplaceMove().api, remoteImages: remoteImages().api, guard: guard().api }, env.notes));
  const tasks = slot("tasks", () => createTasks(k, { projects: projects().api, ai: ai().api, notes: notes().api, chat: chat().api, workplaceMove: workplaceMove().api, notifications: notifications().api, palette: palette().api }));
  // タスクの片付けでワークツリーも消せるようにし、ワークツリーが削除されたらタスク側の作業場所の覚えを捨てて詳細に取り直させる（両方を作ったときだけつなぐ）
  const taskWorktrees = slot("tasks", () => {
    tasks().api.provideWorktrees(worktrees().api.removal);
    worktrees().api.provideTasks(tasks().api.tasksOfWorktree);
    worktrees().api.onBeforeRemove((e) => tasks().api.onBeforeWorktreeRemove(e));
    worktrees().api.onRemoved((e) => tasks().api.onWorktreeRemoved(e.project_id));
  });
  // タスクの GitHub 紐づけの状態は github に聞く（タスクだけのテストでワークツリー・Docker まで作らないよう、両方を作ったときだけつなぐ）
  const taskGitHub = slot("tasks", () => tasks().api.provideGitHub(github().api));
  const database = slot("database", () => createDatabase(k, { projects: projects().api, ai: ai().api, chat: chat().api, notes: notes().api, docker: docker().api, worktrees: worktrees().api, guard: guard().api, palette: palette().api }, { ...env.database, secretCipher: env.secretCipher }));
  const terminal = slot("terminal", () => createTerminal(k, { worktrees: worktrees().api, projects: projects().api, chat: chat().api, devices: devices().api.store, workplaceMove: workplaceMove().api }, { shell: env.platformParts.terminalShell(), ...env.terminal }));
  const browser = slot("browser", () => createBrowser(k, { storage: storage().api, chat: chat().api }, { control: env.browser, clearCache: env.clearBrowserCache }));
  // チャットの 1 回の実行が終わった・予約した作業場所を用意できなかったら、通知の判断へ（通知は chat より下の機能なので、組み立てがつなぐ）
  const turnEndNotices = slot("notifications", () => {
    const { runner } = chat().api;
    runner.onTurnEnded((chatId, outcome) => notifications().api.turnEnded(chatId, outcome.status));
    runner.onReservationFailed((chatId) => notifications().api.turnEnded(chatId, "failed"));
  });
  const ports = slot("ports", () => createPorts(k, { worktrees: worktrees().api, projects: projects().api, chat: chat().api }, { selfPid: env.hostPid, ...env.ports }));
  const meetingRecording = slot("meetingRecording", () =>
    createMeetingRecording(k, { storage: storage().api, voice: voice().api, notes: notes().api, guard: guard().api, projects: projects().api, settings: settings().api, chat: chat().api }, env.meetingRecording),
  );
  const dbBackup = slot("dbBackup", () => createDbBackup(k, { storage: storage().api, trash: trash().api }, env.dbBackup));
  const updates = slot("updates", () => createUpdates(k, { storage: storage().api }, env.updates));
  const folderMove = slot("folderMove", () => createFolderMove(k, { chat: chat().api, projects: projects().api, notes: notes().api, tasks: tasks().api, meetingRecording: meetingRecording().api, dbBackup: dbBackup().api }, { defaultDir: env.notes.defaultDir, run: prepared.folderMove ?? null }));
  /** 並べる順（始める順・止める順の元） */
  const listed: Slot<CoreFeature>[] = [settings, palette, storage, trash, projects, groups, ai, attachments, snippets, userView, notifications, voice, devices, chat, guard, compact, subagents, childChats, visuals, remoteImages, providerSwitch, workplaceMove, queue, projectTrust, chatExpiry, files, aiConfig, git, docker, worktrees, github, notes, tasks, database, terminal, browser, ports, meetingRecording, dbBackup, updates, folderMove];
  if (only) {
    for (const name of only) {
      const found = listed.find((s) => s.label === name);
      if (!found) throw new Error(`機能 ${name} は組み立てにありません`);
      found();
    }
    if (chat.built && notifications.built) turnEndNotices();
    if (tasks.built && worktrees.built) taskWorktrees();
    if (tasks.built && github.built) taskGitHub();
  } else {
    // 作る順（並べる順と違う所がある: 通知・端末はチャットより先に作り、利用者が見ているものはチャットのあと）
    for (const make of [settings, palette, storage, trash, projects, groups, ai, attachments, snippets, notifications, voice, devices, providerHandoffs, chat, userView, guard, compact, subagents, childChats, visuals, remoteImages, providerSwitch, workplaceMove, queue, projectTrust, chatExpiry, files, aiConfig, git, docker, worktrees, github, notes, tasks, taskWorktrees, taskGitHub, database, terminal, browser, turnEndNotices, ports, meetingRecording, dbBackup, updates, folderMove]) make();
  }
  const features = listed.filter((s) => s.built).map((s) => s());
  return {
    features,
    hooks: {
      ...(devices.built ? { deviceAuth: devices().api.auth } : {}),
      deviceMaySee: (event) => deviceTypes.has(event.type),
      status: () => ({
        mobile_enabled: devices.built && devices().api.mobileEnabled(),
        agents: chat.built ? chat().api.runner.stats() : { running: 0 },
        meeting_recording: meetingRecording.built && meetingRecording().api.recording(),
        work_before_quit: beforeQuitCount(features),
      }),
      ...(chat.built ? { mcp: chat().api.mcpTools } : {}),
    },
    apis: {
      get storage() {
        return existing(storage).api;
      },
      get trash() {
        return existing(trash).api;
      },
      get ai() {
        return existing(ai).api;
      },
      get uploads() {
        return existing(attachments).api.uploads;
      },
      get userViews() {
        return existing(userView).api;
      },
      get devices() {
        return existing(devices).api;
      },
      get notifications() {
        return existing(notifications).api;
      },
      get chat() {
        return existing(chat).api;
      },
      get docker() {
        return existing(docker).api;
      },
      get worktrees() {
        return existing(worktrees).api;
      },
      get github() {
        return existing(github).api;
      },
      get notes() {
        return existing(notes).api;
      },
      get workplaceMove() {
        return existing(workplaceMove).api;
      },
      get tasks() {
        return existing(tasks).api;
      },
    },
    runningChats: () => (chat.built ? chat().api.runner.busyChats() : []),
    lingeringWork: () => lingeringCount(features),
    workBeforeQuit: () => beforeQuitCount(features),
    pauseForQuit: (on) => void (chat.built && chat().api.runner.pauseForQuit(on)),
    awakeNeeds: () => ({ running: chat.built ? chat().api.runner.stats().running : 0, mobileEnabled: devices.built && devices().api.mobileEnabled() }),
    get terminals() {
      return existing(terminal).api;
    },
  };
}
