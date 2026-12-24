import { randomUUID } from "node:crypto";
import type { ChatQueueGate, TrustCheck } from "@/features/chat/core/ports";
import { executeTurn } from "./turn/execute";
import { ChatRuns } from "./chatRuns";
import type { ChatRun, TurnHandle } from "./chatRun";
import { liveOf } from "@/features/chat/core/live";
import { executeShellEffect } from "./shellEffects";
import { step } from "@/features/chat/core/run/machine/step";
import { isBusy } from "@/features/chat/core/run/machine/state";
import type { ChatRunState, Effect, Env, RunEvent, TrustHold, TurnKind, TurnOutcome } from "@/features/chat/core/run/machine/types";
import { TrustAsks } from "./trustAsks";
import { TellWaits } from "./tellWaits";
import { WorkplaceHeld, WorkplaceHolds } from "./workplaceHolds";
import type { WorkplaceHold } from "@/features/chat/core/holdMark";
import type { Occupied } from "@shared/foundation/workplaceHold";
import { preCompactSent } from "@/features/chat/core/run/machine/marks";
import { awaitsResume, failureHandlingAtEnd } from "@/features/chat/core/run/machine/recovery";
import type { ChatRecovery } from "@/features/chat/core/run/recovery/recovery";
import { Conflict, Invalid, NotFound, type AppError } from "@/foundation/core/errors";
import type { OutboxEnv } from "@shared/chat/outbox";
import type { CompactTrigger } from "@shared/ai/turnEvents";
import type { TellResult } from "@shared/chat/send";
import type { Chat, QueuedMessage, WorkChain } from "@shared/chat/types";

import type { TurnRequest } from "@/features/chat/core/run/turn/contributor";
import type { RunnerDeps } from "./runner";
import type { Dispatched, ShellDeps, ShellHooks } from "./shellTypes";

/** 決まりが断った理由を、失敗の種類の例外にする */
export const rejection = (status: 400 | 404 | 409, message: string): AppError => (status === 400 ? new Invalid(message) : status === 404 ? new NotFound(message) : new Conflict(message));

/**
 * チャットの実行の殻: 出来事を dispatch で 1 件ずつ純粋な step（machine/step.ts）に渡して状態を書き、返った命令を実行する
 * （作業を動かす・いまの作業に足す・記録・持ち時間の待ち・再開の段取り）。命令の実行が出した出来事は積んで続けて回し、入れ子にしない。
 * 作業中の様子（chat_live）は、回し終えたときに変わっていれば 1 回だけ配る（配るのは ChatRuns の publish 1 か所）
 */
export class RunShell {
  readonly runs: ChatRuns;
  /** 止まったあとの再開の段取り（runner.ts が殻を作ったあとで渡す） */
  recovery!: ChatRecovery;
  /** 1 回の実行に渡すもの（runner.ts が作業中かを返す関数を足して渡す） */
  turnDeps!: RunnerDeps;
  /** アプリを終えるところ（待ちの列を送らない） */
  shuttingDown = false;
  /** プロジェクトの信頼の答えを待つ回答待ち（チャットごとに 1 つ） */
  readonly trustAsks: TrustAsks;
  /** 作業場所の片付け中の印と、使い始めている登録 */
  readonly holds: WorkplaceHolds;
  /** 回している出来事の列（チャットごと） */
  private readonly queues = new Map<number, RunEvent[]>();
  /** 足した結果を待っている「いま」と、足せた「いま」（チャットごと） */
  private readonly tells = new TellWaits();
  private readonly startedFns = new Set<(chatId: number) => void>();
  private readonly endedFns = new Set<(chatId: number, outcome: TurnOutcome) => void>();
  private readonly queueGates = new Map<string, ChatQueueGate>();

  constructor(
    readonly deps: ShellDeps,
    readonly hooks: ShellHooks,
  ) {
    this.runs = new ChatRuns({ store: deps.store, providerHandoff: deps.providerHandoff, bus: deps.bus, clock: deps.clock, editTtlMs: deps.editHoldTtlMs, noteWaitOf: (chat) => this.noteWaitOf(chat), dispatch: (chatId, event) => this.dispatch(chatId, event) });
    this.trustAsks = new TrustAsks({ store: deps.store, approvals: deps.approvals });
    this.holds = new WorkplaceHolds({
      working: (chatId) => this.isBusy(chatId) || this.runs.peek(chatId)?.run.gates.recovery?.step.at === "resuming",
      released: (chatId, dropped) => void (this.runs.peek(chatId) && this.dispatch(chatId, { type: dropped ? "drop_waiting" : "workplace_released" })),
      freed: () => hooks.workplaceFreed(),
      clock: deps.clock,
      log: deps.log,
    });
  }

  /**
   * 出来事を回す: 1 件ずつ step に渡して状態を書き（出す箱が変わったら保存）、命令を実行する。命令の実行が出した出来事は列に積んで続けて回す。
   * 回し終えたら、足した結果を待つ「いま」に答え、作業中の様子が変わっていれば 1 回だけ配る
   */
  dispatch(chatId: number, event: RunEvent): Dispatched {
    const queued = this.queues.get(chatId);
    if (queued) {
      queued.push(event);
      return { effects: [], started: [], queued: true };
    }
    const queue = [event];
    this.queues.set(chatId, queue);
    const run = this.runs.get(chatId);
    const before = JSON.stringify(liveOf(run));
    let first: Dispatched | null = null;
    let idled = false;
    try {
      for (let e = queue.shift(); e; e = queue.shift()) {
        const prev = run.run;
        const { state, effects } = step(prev, e, this.envOf(chatId, run));
        run.commit(state);
        // chats.status は段階の写し: 作業していないに戻ったら、最後に終わった実行の結果を書く（命令の前に。命令が出す出来事は書いたあとの状態で決める）
        const idle = state.phase.kind === "idle";
        const back = idle && prev.phase.kind !== "idle";
        if (back) idled = true;
        // 失敗の扱いも同じ更新で書く（自動で再開を待つ失敗を、一瞬でも失敗と見せない）。作業していない間に待つのをやめた・待ち始めたら書き直す。
        // 作業を動かさずに戻ったときも書き直す（準備の間に待つのをやめたら、ここまで書いていない。作業場所を移したとき）
        if (back && run.endStatus !== null) {
          this.deps.store.chats.update(chatId, { status: run.endStatus, failure_handling: failureHandlingAtEnd(run.endStatus, state.gates.recovery) });
          run.endStatus = null;
        } else if (back || (idle && awaitsResume(prev.gates.recovery) !== awaitsResume(state.gates.recovery))) this.deps.store.chats.setAwaitingResume(chatId, awaitsResume(state.gates.recovery));
        // 続けて次の準備に入る: 結果を先に書いておく（準備の間に落ちたとき、起動時に「作業中のまま」= 中断と数えないように。知らせるのは作業していないに戻ったとき）
        if (run.endStatus !== null && state.phase.kind === "preparing" && prev.phase.kind !== "preparing") this.deps.store.chats.noteEnded(chatId, run.endStatus);
        this.trace(chatId, e, prev, state, effects);
        const started: Promise<void>[] = [];
        for (const effect of effects) this.runEffect(chatId, run, effect, started);
        first ??= { effects, started };
      }
    } finally {
      this.queues.delete(chatId);
    }
    // 信頼の答えを待っていた送信待ちがなくなったら（外した・送った）、もう待たない
    if (run.outbox.later.length === 0) this.trustAsks.withdraw(chatId);
    this.tells.settle(chatId, run.run);
    if (JSON.stringify(liveOf(run)) !== before) run.changed();
    if (idled) this.hooks.becameIdle(chatId);
    return first!;
  }

  /** 出来事を回し、断られたら失敗の種類の例外を投げる（答えを読むので、出来事を回している間 = 命令の実行の中からは呼ばない） */
  run(chatId: number, event: RunEvent): Dispatched {
    const done = this.dispatch(chatId, event);
    if (done.queued) throw new Error("出来事を回している間に、送る・送信待ちの受け手を呼びました");
    const rejected = done.effects.find((e) => e.do === "reject");
    if (rejected) throw rejection(rejected.status, rejected.message);
    return done;
  }

  /** 送るの答え（すぐ送ったなら、送る準備が済むまで待つ。いまの作業に足すところなら、足した結果を待つ） */
  async answer(chatId: number, done: Dispatched): Promise<TellResult["result"]> {
    const reply = done.effects.find((e) => e.do === "reply");
    await Promise.all(done.started);
    if (!reply || reply.result === "sent") return "sent";
    return reply.result === "pending" ? this.waitTell(chatId, reply.id!) : reply.result;
  }

  /** 出す箱に行を作るときの時刻と ID */
  outboxEnv(): OutboxEnv {
    return { now: this.deps.clock.iso(), newId: randomUUID };
  }

  /** その作業場所とチャットの AI を動かしてよいか（プロジェクトの信頼の門。門の登録がなければ、止めずに動かしてよい） */
  trustOf(chat: Pick<Chat, "project_id" | "worktree_path" | "provider">): TrustCheck {
    return this.deps.trustGate?.checkOf(chat) ?? { hold: null, stopped: [] };
  }

  /** そのチャットで新しい作業を始めさせない、プロジェクトの信頼の理由（門の登録がなければ null） */
  trustHoldOf(chatId: number): TrustHold | null {
    const chat = this.deps.store.chats.get(chatId);
    return chat ? this.trustOf(chat).hold : null;
  }

  /** ノートの準備を待つなら「〇〇が終わったら」までの文（ノートのチャットでない・登録がなければ null） */
  noteWaitOf({ project_id, note_path }: Pick<Chat, "project_id" | "note_path">): string | null {
    return note_path === null ? null : (this.deps.noteGate?.waitOf({ project_id, note_path }) ?? null);
  }

  /** step に渡す読むだけの入力（時刻と ID・会話があるか・引き継ぎの門・圧縮前指示・信頼の門） */
  private envOf(chatId: number, run: ChatRun): Env {
    const { store } = this.deps;
    // 信頼の門は作業場所の設定ファイルを読むので、始める直前に初めて呼ばれたときだけ読み、同じ出来事の中では覚えた答えを使う
    let hold: TrustHold | null | undefined;
    let noteWait: string | null | undefined;
    const chat = store.chats.get(chatId);
    const pending = this.deps.providerHandoff?.pending(chatId);
    const switched = pending ? store.events.get(pending.eventId) : undefined;
    return {
      ...this.outboxEnv(),
      shuttingDown: this.shuttingDown,
      hasSession: Boolean(chat?.session_id),
      hasTurnEndTasks: this.hooks.hasTurnEndTasks(chatId),
      providerHandoff: run.handoff()?.state ?? null,
      providerHandoffQueued: switched?.type === "provider_switched" ? (switched.data.queued_ids ?? []) : [],
      preCompact: chat ? this.hooks.preCompactOf(chat.project_id) : null,
      preCompactSent: preCompactSent(run.marks),
      autoResumeOnReconnect: store.settings.get().auto_resume_on_reconnect,
      // 終わった実行の結果は、作業していないに戻るまで chats.status に書かないので、それを先に見る
      chatFailed: (run.endStatus ?? chat?.status) === "failed",
      trustHold: () => (hold === undefined ? (hold = this.trustHoldOf(chatId)) : hold),
      workplaceHeld: () => this.holds.heldChat(chatId),
      noteWait: () => (noteWait === undefined ? (noteWait = chat ? this.noteWaitOf(chat) : null) : noteWait),
    };
  }

  /** 送る直前の照らし合わせを登録・取得する */
  registerQueueGate(gate: ChatQueueGate): void {
    this.queueGates.set(gate.kind, gate);
  }

  queueGateOf(kind: string): ChatQueueGate | undefined {
    return this.queueGates.get(kind);
  }

  /** 人が送信待ちから消した印のある行を、印を登録した機能に知らせる（失敗しても消したのは戻さない） */
  queueRemoved(items: readonly QueuedMessage[]): void {
    for (const item of items) {
      const gate = item.gate ? this.queueGates.get(item.gate.kind) : undefined;
      try {
        gate?.onRemoved?.(item);
      } catch (e) {
        (this.deps.log ?? console).warn(`送信待ちから消した行を知らせられませんでした: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** 命令を 1 つ実行する（本体は shellEffects.ts） */
  private runEffect(chatId: number, run: ChatRun, effect: Effect, started: Promise<void>[]) {
    executeShellEffect(this, chatId, run, effect, started);
  }

  /**
   * 送った指示をすぐ動かす（同時に動かす数は決めない）。動かし始めたら turn_started、終わったら作業の終わりの見張りに知らせてから turn_ended を渡す。
   * chain: 続きとして引き継ぐ一続きの作業（省けば新しく始める）
   */
  async execute(chatId: number, item: TurnRequest, turn: TurnKind, compactBy: CompactTrigger | null, chain?: WorkChain) {
    const run = this.runs.get(chatId);
    const handle: TurnHandle = { abort: new AbortController(), control: null };
    run.setHandle(handle);
    if (this.deps.store.chats.get(chatId)?.status !== "running") this.deps.store.chats.update(chatId, { status: "running" });
    this.dispatch(chatId, { type: "turn_started", turn, compactBy, ...(chain ? { chain } : {}) });
    for (const fn of this.startedFns) fn(chatId);
    let outcome: TurnOutcome = { status: "failed", network: false };
    try {
      outcome = await executeTurn(this.turnDeps, run, item, handle.abort.signal);
    } finally {
      if (run.handle === handle) run.setHandle(null);
      run.endStatus = outcome.status;
      for (const fn of this.endedFns) fn(chatId, outcome);
      this.dispatch(chatId, { type: "turn_ended", outcome });
    }
  }

  /** 作業を動かし始めた・1 回の実行が終わった（作業の終わりにすることより前）を聞く（やめる関数を返す） */
  onTurnStarted(fn: (chatId: number) => void): () => void {
    this.startedFns.add(fn);
    return () => void this.startedFns.delete(fn);
  }

  onTurnEnded(fn: (chatId: number, outcome: TurnOutcome) => void): () => void {
    this.endedFns.add(fn);
    return () => void this.endedFns.delete(fn);
  }

  /** 足せた「いま」を覚える（足した結果を待っているものだけ） */
  markTold(chatId: number, id: string) {
    this.tells.markTold(chatId, id);
  }

  /** その「いま」を足した結果を待つ（足せた told・預かった held） */
  waitTell(chatId: number, id: string): Promise<"told" | "held"> {
    return this.tells.wait(chatId, this.runs.get(chatId).run, id);
  }

  /** チャットを消したとき: 足した結果を待っている「いま」は預かったことにして答え、信頼の回答待ちを取り下げ、作業中の状態を捨てる */
  forget(chatId: number) {
    this.trustAsks.withdraw(chatId);
    this.tells.forget(chatId);
    this.runs.forget(chatId);
  }

  /** チャット（なければ 404） */
  requireChat(chatId: number): Chat {
    const chat = this.deps.store.chats.get(chatId);
    if (!chat) throw new NotFound("チャットが見つかりません");
    return chat;
  }

  /** 作業中か（段階が作業していないでなければ。まだ状態がなければ作業していない） */
  isBusy(chatId: number): boolean {
    const run = this.runs.peek(chatId);
    return run ? isBusy(run.run) : false;
  }

  /** チャットに触れない理由（作業中・作業場所の片付け中。触ってよければ null） */
  occupiedBy(chatId: number): Occupied | null {
    return this.isBusy(chatId) ? "busy" : this.holds.heldChat(chatId) ? "held" : null;
  }

  /** 作業中（送る準備の途中も）・作業場所の片付け中なら 409。action は「削除」「分岐」などの、できない操作の名前。own は、片付けている自分の印（自分の片付けの中で行う操作は断らない） */
  requireIdle(chatId: number, action: string, own?: WorkplaceHold): void {
    if (this.isBusy(chatId)) throw new Conflict(`作業中のチャットは${action}できません。終わってから（または中断してから）行ってください`);
    if (this.holds.heldChat(chatId, own)) throw new WorkplaceHeld();
  }

  /** 出来事・変わった項目・命令を 1 行ずつ書く（trace の関数があるときだけ） */
  private trace(chatId: number, event: RunEvent, prev: ChatRunState, next: ChatRunState, effects: Effect[]) {
    if (!this.deps.trace) return;
    const changed = (Object.keys(next) as (keyof ChatRunState)[]).filter((key) => JSON.stringify(prev[key]) !== JSON.stringify(next[key]));
    this.deps.trace(`chat ${chatId} ${event.type} → ${changed.join(",") || "-"} | ${effects.map((e) => e.do).join(",") || "-"}`);
  }
}
