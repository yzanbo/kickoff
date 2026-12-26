// チャットの機能のコアの入口（ほかの機能はここだけを読む）
import path from "node:path";
import { McpToolHost } from "@/foundation/core/aiTools/host";
import type { Caller } from "@/foundation/core/http/caller";
import { mergeSearchIndex } from "@/foundation/core/db/reclaim";
import { idParam } from "@/foundation/core/http/implement";
import type { CoreFeature } from "@/foundation/core/feature";
import type { RecoveredReason } from "@/foundation/core/host/protocol";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi, ChatDeps, ChatEnv } from "./api";
import { ApprovalCenter } from "./approvals";
import { chatTitlesOf } from "./db/chatTitles";
import { chatDeltaStage } from "./deltaStage";
import { endInterruptedTurns } from "./run/turn/result";
import { createChatRunner } from "./run/runner";
import { setupChatTrash } from "./chatTrashSetup";
import { trashChat } from "./sessions/chatTrash";
import type { SessionsUsedElsewhere } from "./sessions/siblingSessions";
import { switchedSessionTrash } from "./sessions/sessionTrash";
import { ChatRemover } from "./tools/aiChatRemove";
import { paletteChats } from "./tools/paletteChats";
import { registerProjectHooks } from "./projectHooks";
import type { TurnContributor } from "./run/turn/contributor";
import type { ChatTaskLinker, ChatTaskOf } from "./ports";
import { approvalRoutes } from "./routes/approvals";
import { chatRoutes } from "./routes/chats";
import { queueRoutes } from "./routes/queue";
import { orphanSessionRoutes, sessionCleanupRoutes } from "./routes/sessions";
import { turnRoutes } from "./routes/turns";
import { databaseStats } from "./db/stats";
import { createChatStores, type ChatStoreDeps } from "./stores";
import { createFileSnapshotStore } from "./db/fileSnapshots";
import { FILE_SNAPSHOTS_FOLDER, FileSnapshots } from "./snapshots/fileSnapshots";
import { snapshotTurnParts } from "./snapshots/turnSnapshots";
import { createNoteChatLink } from "./notesLink";
import { createMoveBases } from "./moveBases";
import { newChatStarter } from "./newChat";
import { registerChatStorage } from "./storage/storageSource";
import { awaitingSessionIds } from "@/features/trash/core/index";
import type { SessionHolders } from "./sessions/sessionUse";

export type { ChatRunner } from "./run/runner";
export type { ChatRunPort } from "./run/runnerTypes";
export { requireFree, WorkplaceHeld } from "./run/workplaceHolds";
export type { WorkplaceHold } from "./holdMark";
export type { StartNewChat } from "./newChat";
export type { MoveBases } from "./moveBases";
export type { TurnEndTask } from "./turnEnd";
export { turnProjects, type TurnContributor } from "./run/turn/contributor";
export type { PromptSection } from "./prompt/sections";
export { appendSections } from "./prompt/compose";
export { readOnlyReferences } from "./turnFolders";
export { preCompactSent } from "./run/machine/marks";
export { depthOf, descendantsOf, lineageOf, lineageUpward } from "./family";
export { openPlaceInput, workOpenPlaceInput } from "./tools/open";
export { toolChat } from "./tools/context";
export { isCommonChatTurn, isOtherProjectWrite, moveTargetProject, projectForTool, projectRefInput, projectRefSchema, readableProjects, userProjectsForCommonChat } from "./tools/projectScope";
export { approveAiWrite, assertAiWriteAllowed } from "./tools/aiWriteApproval";
export { workdirOf } from "./workdir";
export { resumePointBefore } from "./sessionPoints";
export { continuationAt, copyExactly, copyPlanOf, keptBoundaries, prepareContinuation, settledEnd } from "./continuation";
export { prepareTranscriptHandoff, transcriptHandoffData, type TranscriptFiles, type TranscriptHandoff } from "./transcriptHandoffPrepare";
export { replaceSession, type CopiedSession, type SessionTrash } from "./sessionSwitch";
export type { ChatAttachments, ChatDetachPort, ChatQueueGate, ChatTrustGate, ProviderHandoffPort, ProviderSwitchPort, QueueGateAt, QueueGateCheck, TrustCheck } from "./ports";
export type { ReservedMessage } from "./run/reservations";
export { ReservedMoveError, type PlannedMove, type ReservedMover, type ReservedStop } from "./reservedMover";
export { updateChat } from "./update";
export { clearFamilyReservations, discardedInstead } from "./clearReservations";
export type { ChatStoreDeps, ChatStores, SessionCopyStores } from "./stores";
export { attachmentSourceSchema, CONTENT_REQUIRED, firstMessageShape, hasContent, messageText, notePathSchema, restrictionsShape } from "./routes/schemas";
export { reserveMoveSchema } from "./routes/sendSchemas";
export { assertCreateRestrictions } from "./restrictions";
export { assertAutoCompactTokens } from "./autoCompact";

/** 前のコアの終わり方ごとの、中断したチャットに残す文 */
const RECOVERED_MESSAGES: Record<RecoveredReason, string> = {
  quit: "アプリの終了により中断しました。メッセージを送ると続きから再開できます。",
  crash: "Kickoff のコアが止まったため中断しました。メッセージを送ると続きから再開できます。",
  restored: "Kickoff のデータを控えに戻したため中断しました。メッセージを送ると続きから再開できます。",
};

export type { ChatApi, ChatDeps, ChatEnv } from "./api";

/** チャットの実行（殻 ChatRunner・承認・起動したときの再開の確かめ・削除の予約・チャットとプロジェクトのゴミ箱の扱い）。エージェントは先に止める */
export function createChat(k: Kernel, deps: ChatDeps, env: ChatEnv): CoreFeature<ChatApi> {
  const { bus } = k;
  let taskOf: ChatTaskOf | null = null;
  let taskLinker: ChatTaskLinker | null = null;
  const sessionHolders: SessionHolders = { remembered: deps.providerHandoff.rememberedSessions, awaiting: (ids, db = k.db) => awaitingSessionIds(db, ids) };
  const store: ChatStoreDeps = {
    ...createChatStores(k.db, (e) => bus.publish(e), k.settings, sessionHolders, () => taskOf, (err) =>
      k.log.warn("チャットのタスクを決められませんでした", err),
    ),
    db: k.db,
    settings: k.settings,
    projects: deps.projects.store,
    groups: deps.groups.store,
    trash: deps.trash.items,
    snippets: deps.snippets,
    aiDefaults: deps.ai.defaults,
  };
  // グループを消したら、中のチャットをグループなしに戻して知らせる
  deps.groups.useMembers({
    idsIn: (group) => store.chats.list({ projectId: group.project_id, includeArchived: true }).flatMap((c) => (c.group_id === group.id ? [c.id] : [])),
    ungrouped: (chatId) => bus.publish({ type: "chat", chat: store.chats.get(chatId)! }),
  });
  const { trash: trashBin, attachments } = deps;
  const { providers, keys: providerKeys, usage } = deps.ai;
  const deltas = chatDeltaStage(k.clock);
  bus.use(deltas);
  // 前回の終了で作業の途中で止まったチャット（落ちて作業中のまま残ったものを失敗にし、終えるときに印を付けたものと一緒に返す）は、起動したときの再開の確かめで聞く
  const recovered = store.chats.recoverInterrupted(RECOVERED_MESSAGES[env.recoveredReason ?? "quit"]);
  if (recovered.length > 0) k.log.info(`前回の終了で作業の途中で止まったチャットが ${recovered.length} 件あります（起動したときの再開の確かめで聞きます）`);
  // そのうち最後の作業に終わりの記録がないもの（終える・落ちるときに書けなかった）に、終わりの記録と止まったサブエージェントのお知らせを足す
  endInterruptedTurns(store, recovered);
  // 控えに戻したときは再開を聞かない（控えのあとに終えた作業かもしれず、続けると同じ書き換えを二度する）
  const restored = env.recoveredReason === "restored";
  if (restored) store.chats.clearResumePending();
  const approvals = new ApprovalCenter(bus, k.clock);
  // AI の rm の代わりの kickoff-trash（置けていなければ守りも付けない。AI が消せなくなって止まらないように）
  const trashCommand = env.trashCommandFile ? { path: env.trashCommandFile, dir: trashBin.dir } : undefined;
  const { recoveredReason: _reason, sessionsElsewhere: elsewhere, trashCommandFile: _file, mcpBaseUrl, fileSnapshots: takeSnapshots, ...timing } = env;
  const sessionsElsewhere: SessionsUsedElsewhere | undefined = elsewhere ? (ids) => elsewhere(ids, sessionHolders) : undefined;
  // 長いチャットを直近の区切りだけの新しいセッションに乗り換えたら、古い会話記録を Kickoff のゴミ箱（3 日）へ
  const sessionTrash = switchedSessionTrash({ store, trashBin, sessionsElsewhere });
  // AI の操作ツールを実行ごとの鍵で出すコアの MCP サーバー（どの CLI もこの Mac の中から HTTP でつなぐ）
  const mcpTools = new McpToolHost(() => mcpBaseUrl);
  // KICKOFF_RUN_TRACE=1 なら、実行の出来事・変わった項目・命令を 1 行ずつログに書く
  const trace = process.env.KICKOFF_RUN_TRACE === "1" ? (line: string) => k.log.info(`[run] ${line}`) : undefined;
  // 上の機能が登録した、実行に足すもの（組み立ての順 = 登録の順。実行ごとに order の順に集める）
  const contributors: TurnContributor[] = [];
  // ファイルの控えの置き場は保存先の下（AI の砂場からは読めない）。どの AI の作業も、始めと終わりに控える
  const fileSnapshots = takeSnapshots === false ? null : new FileSnapshots({ root: path.join(k.paths.dataDir, FILE_SNAPSHOTS_FOLDER), store: createFileSnapshotStore(k.db), log: k.log, trash: trashBin });
  if (fileSnapshots) contributors.push(snapshotTurnParts(fileSnapshots, (chatId) => store.events.latestId(chatId)));
  const runner = createChatRunner({ store, approvals, providers, usage, attachments, aiTools: deps.aiTools, providerHandoff: deps.providerHandoff, bus, trashCommand, sessionTrash, toolHost: mcpTools, providerKeys, contributors, interrupted: restored ? [] : recovered, clock: k.clock, trace, log: k.log, ...timing });
  // ゴミ箱に入れたチャット・プロジェクトと、不要になったセッション・添付の後片付けを設定する
  const titlesOf = chatTitlesOf(k.db);
  // 消した会話の跡が検索の索引に残るので、DB の空きを Mac に返す前にまとめる
  k.reclaim.addShrinkStep(() => mergeSearchIndex(k.db, "chat_event_search"));
  const { onChatsPurged, addProjectPurgeStep, holdSnapshotSweep } = setupChatTrash({
    trash: trashBin,
    store,
    providers,
    disposer: deps.ai.sessions,
    now: () => k.clock.now(),
    log: k.log,
    attachments,
    clock: k.clock,
    remembered: deps.providerHandoff.sessionsOf,
    sessionsElsewhere,
    fileSnapshots,
    titlesOf,
    runner,
  });
  registerProjectHooks(deps.projects, store, runner);
  registerChatStorage(k, deps.storage, { store, runner, trashBin, holdSnapshotSweep, snapshotsDir: path.join(k.paths.dataDir, FILE_SNAPSHOTS_FOLDER) });
  // チャットのアーカイブ・削除（自分・自分の祖先を頼まれたら作業の終わりに行う予約）
  const chatRemover = new ChatRemover({ store, runner, trashBin });
  runner.provide({ chatRemover });
  deps.palette.provideChats(paletteChats(store, (e) => bus.publish(e)));
  // 送る指示を受けたときに聞く上の機能（userView が送った時点の画面の様子を覚える）
  const sendHooks: ((chatId: number, extras: { user_view: unknown; fromHost: boolean }) => void)[] = [];
  const userSent = (caller: Caller, chatId: number, userView: unknown) => {
    const extras = { user_view: userView, fromHost: caller.kind === "host" };
    for (const fn of sendHooks) fn(chatId, extras);
  };
  const chatParam = idParam((id) => store.chats.get(id), "チャットが見つかりません");
  const startNewChat = newChatStarter({ store, runner, taskLinker: () => taskLinker });
  const routeDeps = { store, bus, streamingText: deltas.streamingText, providers, runner, approvals, attachments, providerHandoff: deps.providerHandoff, userSent, sessionsElsewhere, trashBin, startNewChat, chatParam, projectParam: deps.projects.param, fileSnapshots };
  return {
    name: "chat",
    // エージェントを先に止める（通知のあと・流れ続けている外部コマンドとほかの機能より前）
    stopPhase: "first",
    api: {
      store,
      runner,
      approvals,
      moveBases: createMoveBases({ runner, store }),
      streamingText: deltas.streamingText,
      mcpTools,
      chatRemover,
      trashChat: (chat) => trashChat({ store, trashBin, runner }, chat).id,
      startNewChat,
      fileSnapshots,
      noteChats: createNoteChatLink({ store, runner, trashBin, publish: (e) => bus.publish(e) }),
      sessionsElsewhere,
      sessionTrash,
      provideDetach: (port) => runner.provide({ detach: port }),
      provideTaskOf: (fn) => void (taskOf = fn),
      requireTaskOf: (chat) => taskOf?.(chat) ?? null,
      provideTaskLinker: (linker) => void (taskLinker = linker),
      provideProviderSwitch: (port) => runner.provide({ providerSwitch: port }),
      provideTrustGate: (gate) => runner.provide({ trustGate: gate }),
      provideNoteGate: (gate) => runner.provide({ noteGate: gate }),
      provideResumeHold: (resumeHeld) => runner.provide({ resumeHeld }),
      provideReservedMover: (reservedMover) => runner.provide({ reservedMover }),
      registerQueueGate: (gate) => runner.registerQueueGate(gate),
      addTurnContributor: (c) => void contributors.push(c),
      onForget: (fn) => runner.onForget(fn),
      onUserSend: (fn) => void sendHooks.push(fn),
      onChatsPurged,
      addProjectPurgeStep,
      titlesOf,
      chatParam,
      stats: () => databaseStats(k.db, k.db.location()),
    },
    routes: [
      chatRoutes(routeDeps),
      turnRoutes(routeDeps),
      queueRoutes(routeDeps),
      approvalRoutes(routeDeps),
      orphanSessionRoutes(routeDeps),
      sessionCleanupRoutes({ store, disposer: deps.ai.sessions, now: () => k.clock.now() }),
    ],
    // 作業の終わりの予約で、行っている途中のもの（待つ間に、待っていた予約が新しい片付けを始めないようにもする）
    lingering: runner.turnEndWork,
    // エージェント → 削除の予約（流れ続けている外部コマンドは、このあと土台が聞かずに止める）
    stop: () => runner.shutdown(),
  };
}

export { chatTranscript, transcriptFileName } from "./transcript";
export { pauseOutboxes } from "./db/outbox";
export { FILE_SNAPSHOTS_FOLDER } from "./snapshots/fileSnapshots";

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { hasChatsIn, moveChatPaths, rewriteChatTexts } from "./folderMove";
