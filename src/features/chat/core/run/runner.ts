import { RunShell } from "./shell";
import { queueWindow } from "./queueWindow";
import { preparations } from "./preparations";
import { restartResumes } from "./restartResumes";
import { workChains } from "./workChains";
import { waitingWork } from "./waitingWork";
import { reservations } from "./reservations";
import { quitPause } from "./quitPause";
import { rechecks } from "./rechecks";
import type { HoldTarget } from "./workplaceHolds";
import type { WorkplaceHold } from "@/features/chat/core/holdMark";
import { withIdleChat, withIdleChats, type IdleChat, type IdleChatOptions, type IdleChatsOptions } from "./idle";
import { ChatRecovery } from "@/features/chat/core/run/recovery/recovery";
import { stopsMidWork } from "@/features/chat/core/run/machine/state";
import type { ChatRunState, TurnOutcome } from "@/features/chat/core/run/machine/types";
import { TurnEndTasks, type TurnEndKind, type TurnEndTask } from "@/features/chat/core/turnEnd";
import { recordEvent } from "./record";
import { LateToolAnswers } from "@/features/chat/core/tools/lateTools";
import type { ChatQueueGate, TrustCheck } from "@/features/chat/core/ports";
import type { ProjectMcpRef } from "@/features/ai/core/index";
import { systemClock } from "@/foundation/core/clock";
import type { ChatLive, PrepareReason } from "@shared/chat/chatLive";
import { chatName, type Chat } from "@shared/chat/types";
import { compactPromptFor } from "@shared/chat/prompts";
import type { ChatRunPort, RunnerDeps, RunnerProvided } from "./runnerTypes";

/**
 * チャットの実行の殻 ChatRunner を組み立てる。送った指示はすぐ動かす（同時に動かす数は決めない）。1 つのチャットは 1 つの会話で、追加のメッセージを送ると同じセッションを続きから再開する。
 * 操作も知らせも出来事（RunEvent）にして殻の dispatch に渡し、次の状態と命令は純粋な step（machine/step.ts）が決める。殻（shell.ts）は命令を実行するだけ。
 * 受け手は送る・送信待ち（queueWindow.ts）・長い準備と作業の終わりにすること（preparations.ts）・起動したときの再開の確かめ（restartResumes.ts）に分ける
 */
export function createChatRunner(deps: RunnerDeps) {
  const shell = new RunShell(
    { ...deps, clock: deps.clock ?? systemClock },
    {
      preCompactOf: (projectId) => {
        const project = deps.store.projects.get(projectId);
        return project ? compactPromptFor("pre", deps.store.settings.get(), project) : null;
      },
      turnEndTasks: (chatId, _run, effect) => (effect.do === "drop_turn_end_tasks" ? turnEnds.drop(chatId, effect.notice) : turnEnds.settle(chatId)),
      hasTurnEndTasks: (chatId) => turnEnds.hasSettling(chatId),
      becameIdle: (chatId) => {
        turnEnds.retry();
        shell.quitPause.becameIdle(chatId);
      },
      workplaceFreed: () => turnEnds.retry(),
    },
  );
  const window = queueWindow(shell);
  // 作業の終わりに行う予約（ワークツリーの片付け・作業場所の移動・アーカイブ・削除。予約するのは持ち主の機能）
  const turnEnds = new TurnEndTasks({
    runs: shell.runs,
    dispatch: (chatId, event) => void shell.dispatch(chatId, event),
    chatExists: (chatId) => deps.store.chats.get(chatId) !== undefined,
    notice: (chatId, message) => recordEvent(deps.store, shell.runs.get(chatId), { type: "notice", message }),
    log: deps.log,
    clock: shell.deps.clock,
  });
  shell.onTurnEnded((chatId) => turnEnds.turnEnded(chatId));
  const prep = preparations(shell, turnEnds);
  shell.reservations = reservations(shell, turnEnds);
  // 殻の中だけで使うものは、外へ出さない
  const { run: _run, commitGone: _commitGone, statusOf: _statusOf, count, close, settle, rowBases, renameRowBase, ...reserved } = shell.reservations;
  const restart = restartResumes(shell);
  // チャットを消したときに聞く上の機能（守りの「このチャットでは許可」の覚えを捨てる）
  const forgetHooks: ((chatId: number) => void)[] = [];
  // ツールの待ち時間に上限のある AI で、先に答えたツールの結果を次の指示（作業中なら止めずに伝える）で送る
  const lateTools = new LateToolAnswers({ send: (chatId, text) => window.message(chatId, { text, when: "now" }, { keepWhenHeld: true }), exists: (chatId) => deps.store.chats.get(chatId) !== undefined, clock: shell.deps.clock, log: deps.log });
  // 1 回の実行に渡すもの（上の機能の API は attach で両方に足す）
  shell.turnDeps = { ...shell.deps, lateTools };
  const cancel = (chatId: number) => {
    lateTools.stop(chatId);
    shell.dispatch(chatId, { type: "cancel" });
  };
  shell.quitPause = quitPause(shell, cancel);
  shell.recovery = new ChatRecovery({ held: (chatId) => shell.quitPause.holds(chatId) || (shell.deps.resumeHeld?.(chatId) ?? false), store: deps.store, approvals: deps.approvals, runs: shell.runs, clock: shell.deps.clock, dispatch: (chatId, event) => shell.dispatch(chatId, event), send: (chatId, text, chain) => window.message(chatId, { text, resume_workflows: "stopped" }, chain ? { chain } : {}), usage: deps.usage, reconnect: deps.reconnect, usageLimit: deps.usageLimit });
  // 前回、AI が指示を受け取る途中でアプリが終了した場合、自動再送せず確認を待つ。
  deps.providerHandoff?.onBoot();
  // 再起動しても送信待ちの列は残す。作業の途中で止まった・自動で送るまま残ったチャットは、利用者に聞くまで続けない・送らない
  restart.askOnBoot(deps.interrupted ?? []);

  const runner = {
    ...window,
    ...prep,
    ...reserved,
    restartResumes: restart.restartResumes,
    resolveRestartResumes: restart.resolveRestartResumes,
    ...workChains(shell),
    ...waitingWork(shell),
    ...rechecks(shell),
    isBusy: (chatId: number) => shell.isBusy(chatId),
    occupiedBy: (chatId: number) => shell.occupiedBy(chatId),
    requireIdle: (chatId: number, action: string, own?: WorkplaceHold) => shell.requireIdle(chatId, action, own),
    requireNoWork: (chatId: number, action: string, own?: WorkplaceHold) => {
      shell.requireIdle(chatId, action, own);
      reserved.requireNoReservation(chatId, action);
    },
    holdWorkplace: (target: HoldTarget) => shell.holds.hold(target),
    enterWorkplace: <T>(folder: string | null | undefined, fn: () => Promise<T>) => shell.holds.whileEntering(folder, fn),
    /** 作業中でないと確かめてから準備の段階で用意して確定する（失敗なら戻す。idle.ts） */
    withIdleChat: <T>(chatId: number, why: PrepareReason, action: string, fn: (h: IdleChat) => Promise<T>, opts?: IdleChatOptions) => withIdleChat(shell, chatId, why, action, fn, opts),
    withIdleChats: <T>(chatIds: readonly number[], why: PrepareReason, action: string, fn: () => Promise<T>, opts?: IdleChatsOptions) => withIdleChats(shell, chatIds, why, action, fn, opts),
    /** 作業中の様子（チャットの詳細の live。SSE の chat_live と同じ形） */
    live: (chatId: number): ChatLive => shell.runs.live(chatId),
    /** 移り変わる状態（読むだけ。筋書きのテストが送る準備・足している途中かを見る） */
    state: (chatId: number): ChatRunState | undefined => shell.runs.peek(chatId)?.run,
    onTurnStarted: (fn: (chatId: number) => void) => shell.onTurnStarted(fn),
    onTurnEnded: (fn: (chatId: number, outcome: TurnOutcome) => void) => shell.onTurnEnded(fn),
    /** 作業の終わりに行う予約（同じ予約は置き換える。作業していなければすぐ試す。turnEnd.ts） */
    reserveAtTurnEnd: (chatId: number, task: TurnEndTask) => turnEnds.reserve(chatId, task),
    cancelTurnEnd: (chatId: number, kind: TurnEndKind): TurnEndTask | null => turnEnds.cancel(chatId, kind),
    hasTurnEnd: (chatId: number, kind?: TurnEndKind) => turnEnds.has(chatId, kind),
    /** 待っている予約を試し直す（ワークツリーの後片付けが済んだとき） */
    retryTurnEnds: () => turnEnds.retry(),
    /** 終わるときに待つ、行っている途中の予約（settle = まだ始めていないものは行わない。作業場所の用意は片付けずに抜け、会話を写し始めたものだけ移り終えるのを待つ） */
    turnEndWork: {
      count: () => turnEnds.count() + count(),
      async settle() {
        close();
        await Promise.all([turnEnds.stopAndWait(), settle()]);
      },
    },
    /** 予約で片付けるフォルダ（利用者・AI が作業場所を移す先にも、新しいチャットを始める場所にもできない） */
    reservedFolders: () => turnEnds.reservedFolders(),
    /** 移る予約の元に選んだブランチ（消すのを断る。見るのは moveBases.ts） */
    reservedBases: () => [...turnEnds.reservedBases(), ...rowBases()],
    renameReservedBase(chatId: number, from: string, to: string) {
      turnEnds.renameBase(chatId, from, to);
      renameRowBase(chatId, from, to);
    },
    trustOf: (chat: Pick<Chat, "project_id" | "worktree_path" | "provider">): TrustCheck => shell.trustOf(chat),
    continuation: (chatId: number, text: string, afterFinish: boolean) => void shell.dispatch(chatId, { type: "continuation", text, afterFinish }),

    /**
     * 止めて始めた作業場所の MCP を、作業中のチャットで起動する（利用者が使うに変えたとき）。作業していない・途中で起動できない AI なら何もしない
     * （次の作業から起動する）。起動を頼めたら true
     */
    startMcps(chatId: number, mcps: ProjectMcpRef[]): boolean {
      const control = shell.runs.peek(chatId)?.handle?.control;
      if (!control?.startMcps) return false;
      control.startMcps(mcps);
      return true;
    },

    /** 作業中のチャットで MCP サーバーをつなぎ直す（作業していない・途中でつなぎ直せない AI なら何もしない。次の作業で、もう一度つなぐ）。頼めたら true */
    reconnectMcp(chatId: number, name: string): boolean {
      const control = shell.runs.peek(chatId)?.handle?.control;
      if (!control?.reconnectMcp) return false;
      control.reconnectMcp(name);
      return true;
    },

    /**
     * 殻を作ったあとで登録先を受ける（親から外す・AI の切り替えは上の機能が chat.api.provide… で登録する。アーカイブ・削除は殻を使うので殻のあとで作る。
     * 受けるまでは、その操作を断る・AI にそのツールを出さない）
     */
    provide(given: RunnerProvided) {
      Object.assign(shell.deps, given);
      Object.assign(shell.turnDeps, given);
    },
    /** 送信待ちの行の、送る直前の照らし合わせを登録する */
    registerQueueGate: (gate: ChatQueueGate) => shell.registerQueueGate(gate),

    /** 止めるよう頼む（Claude Code のプロセスがサブエージェント・裏のコマンドごと終わるまで、画面は停止ボタンを「停止中…」にする） */
    cancel,

    /** 利用者が終えるのを、頼まれた仕事が済むまで待つ間（on）は作業を止めておく。開き直したら（off）、止めた作業を続けるかを聞く */
    pauseForQuit: (on: boolean): void => (on ? shell.quitPause.begin() : shell.quitPause.end()),

    /** チャットを消したとき: 作業中の状態（送信待ちの列も）を捨て、再開の段取りもやめる */
    forget(chatId: number) {
      if (shell.runs.peek(chatId)) shell.dispatch(chatId, { type: "forget_recovery" });
      turnEnds.forget(chatId);
      lateTools.stop(chatId);
      shell.forget(chatId);
      shell.quitPause.forget(chatId);
      for (const fn of forgetHooks) fn(chatId);
    },

    /** チャットを消したときに聞く（作業中の状態を捨てたあと） */
    onForget(fn: (chatId: number) => void) {
      forgetHooks.push(fn);
    },

    /** 作業中のチャット（送る準備・親の会話を写している途中も。ID の順。名前がなければ既定の名前） */
    busyChats(): { id: number; title: string }[] {
      return shell.runs
        .all()
        .filter((r) => r.busy)
        .map((r) => deps.store.chats.get(r.chatId))
        .filter((c): c is Chat => c !== undefined)
        .map((c) => ({ id: c.id, title: chatName(c, "ui") }))
        .sort((a, b) => a.id - b.id);
    },

    /** 実行中のエージェントの数（接続の詳細の表示用） */
    stats: (): { running: number } => ({ running: shell.runs.running().length }),

    /**
     * アプリ終了時: 実行中のエージェントをすべて止める。止める前に、作業の途中のもの（送る準備・親の会話を写している途中も。作業場所を移しているだけのものは除く）と、
     * 通信の切断でつながるのを待っていた・作業場所の片付けが終わったら再開するチャットに起動したときの再開の確かめの印を付ける（止めると中断で終わり、作業中のまま残らないため。
     * 使用枠の上限を待っていたものは付けない = 戻る時刻が分かれば、そのとき聞く）
     */
    shutdown() {
      shell.shuttingDown = true;
      turnEnds.stop();
      close();
      const stopped = shell.runs.all().filter((r) => stopsMidWork(r.run)).map((r) => r.chatId);
      deps.store.chats.setResumePending([...new Set([...stopped, ...shell.recovery.waitingToResume()])], true);
      shell.recovery.shutdown();
      lateTools.stopAll();
      for (const run of shell.runs.running()) run.handle?.abort.abort();
    },
  };
  return runner satisfies ChatRunPort;
}

/** チャットの実行の殻（受け手の全部。ほかの機能は ChatRunPort だけを受ける） */
export type ChatRunner = ReturnType<typeof createChatRunner>;
