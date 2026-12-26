// コアのプロセス（utilityProcess）の見張り役: 起動して ready を待ち、落ちたら子を止めてから作り直し、応答しなければ知らせ、終わらせる（1 つ分の起動は coreChild.ts・
// 応答の見張りは coreWatchdog.ts・様子の移り変わりは coreState.ts・DB ワーカーは dbWorkers.ts・残った子は leftovers.ts）。コアは HTTP・SSE・WebSocket・SQLite・エージェント・ターミナル・MCP サーバーを持ち、メインはウィンドウ・OS の API・仲立ちだけを持つ（メインの JavaScript の糸は画面の入力の道でもあるので、コアの重さを乗せない）
import type { UtilityProcess } from "electron";
import { errorMessage } from "@shared/foundation/errors";
import type { CoreState } from "@shared/foundation/ipc";
import { createSignal, type Signal } from "@shared/foundation/signal";
import { systemClock, type Clock, type TimerHandle } from "@/foundation/core/clock";
import type { RestoreChoice } from "@/foundation/core/db/restore";
import type { AwakeNeeds, CoreEvents, CoreMethods, CoreReady, HostEvents, RecoveredReason } from "@/foundation/core/host/protocol";
import type { ChildProcessNote } from "@/foundation/core/system/childProcesses";
import type { CoreRpc } from "@/foundation/core/host/rpc";
import { applyChildNote, type CoreChildren } from "./coreChildren";
import { CRASH_HISTORY_MS, restartDelay } from "./coreRestart";
import { coreStateAfter, type CoreStateEvent } from "./coreState";
import { CoreStartError, forkCore, killCore, type CoreProcessOptions, type FailureAnswer } from "./coreChild";

export type { HostHandlers } from "./coreChild";
import { CORE_PING_EVERY_MS, CORE_UNRESPONSIVE_MS, createWatchdog, type Watchdog } from "./coreWatchdog";
import { DbWorkerPool } from "./dbWorkers";
import { stopLeftovers } from "./leftovers";

/** コアからの知らせのうち、メインの部品へ配るもの */
const FORWARDED = ["notify", "compacting", "awake", "browser.touch", "stall", "children", "notifications.menubar", "meetingRecording.hotkey", "meetingRecording.busy", "meetingRecording.notice", "meetingRecording.places", "meetingRecording.openPrivacy"] as const;

/** 終了の結果: exited = 待つ上限までに終わった・terminated = 終わらず SIGTERM を送った・none = コアのプロセスがなかった */
export type CoreCloseResult = "exited" | "terminated" | "none";

export class CoreProcess {
  state: CoreState = "starting";
  private child: UtilityProcess | null = null;
  private rpc: CoreRpc | null = null;
  private exited: Promise<void> = Promise.resolve();
  private readonly events = new Map<string, Signal<unknown>>(FORWARDED.map((name) => [name, createSignal<unknown>()]));
  private readonly states = createSignal<CoreState>();
  private readonly children: CoreChildren = new Map();
  private readonly dbWorkers: DbWorkerPool;
  private readonly watchdog: Watchdog;
  private crashTimes: number[] = [];
  private restartTimer: TimerHandle | null = null;
  private readonly clock: Clock;
  private closing = false;
  /** ready を受けたコアの pid（落ちたあと、止める子の親として確かめる） */
  private corePid: number | null = null;
  ready: CoreReady | null = null;
  /** コアから届いた最後の眠らせない理由（落ちたら null） */
  lastAwake: AwakeNeeds | null = null;

  constructor(private readonly opts: CoreProcessOptions) {
    this.clock = opts.clock ?? systemClock;
    this.dbWorkers = new DbWorkerPool(opts.dbWorkerFile, (workerId, reason) => this.rpc?.emit("dbWorker.exit", { workerId, reason }));
    this.watchdog = createWatchdog({
      ping: () => (this.rpc && !this.closing ? this.rpc.call("ping") : null),
      everyMs: CORE_PING_EVERY_MS,
      limitMs: CORE_UNRESPONSIVE_MS,
      onResponded: () => {
        if (this.state === "unresponsive") this.opts.log("コアが応答するようになりました");
        this.transition("responded");
      },
      onSilent: (silentMs) => {
        if (this.state === "ready") this.opts.log(`コアが ${Math.round(silentMs / 1000)} 秒応答しません`);
        this.transition("silent");
      },
      clock: this.clock,
    });
  }

  /** コアからの知らせを受ける（作り直しても受け続ける） */
  on<K extends (typeof FORWARDED)[number]>(name: K, fn: (payload: CoreEvents[K]) => void): () => void {
    return this.events.get(name)!.subscribe(fn as (payload: unknown) => void);
  }

  /** 様子の変化を受ける（眠らせない仕組みなど） */
  onState(fn: (state: CoreState) => void): () => void {
    return this.states.subscribe(fn);
  }

  /** コアを呼ぶ（いまのコアがなければ失敗） */
  call<M extends keyof CoreMethods & string>(method: M, ...args: Parameters<CoreMethods[M]>): ReturnType<CoreMethods[M]> {
    if (!this.rpc) return Promise.reject(new Error("Kickoff のコアが動いていません")) as ReturnType<CoreMethods[M]>;
    return this.rpc.call(method, ...args);
  }

  /** コアへ返事のない知らせを送る（いまのコアがなければ捨てる） */
  emit<E extends keyof HostEvents & string>(name: E, payload: HostEvents[E]): void {
    this.rpc?.emit(name, payload);
  }

  /** 最初の起動。控えに戻せるなどの失敗なら聞いて、選んだもので起こし直す。ほかの失敗・選ばなかったときは投げる（メインは「Kickoff を起動できません」を出して終える） */
  async start(): Promise<CoreReady> {
    let choice: RestoreChoice | null = null;
    for (;;) {
      try {
        return await this.spawn("quit", choice);
      } catch (e) {
        const answer = await this.askAbout(e, true);
        if (e instanceof CoreStartError) e.answered = answer === "later" || this.closing;
        if (this.closing || typeof answer === "string") throw e;
        choice = answer;
        // 前のコアが DB を閉じて終わってから入れ替える
        await this.exited;
      }
    }
  }

  private async askAbout(e: unknown, starting: boolean): Promise<FailureAnswer> {
    if (this.closing || !(e instanceof CoreStartError) || !e.failure) return "unavailable";
    return this.opts.ask(e.failure, starting);
  }

  private transition(event: CoreStateEvent) {
    const next = coreStateAfter(this.state, event);
    if (this.state === next) return;
    this.state = next;
    this.opts.onState(next);
    this.states.emit(next);
  }

  /** fork → init → ready / failed / exit を待つ */
  private spawn(recoveredReason: RecoveredReason, choice: RestoreChoice | null): Promise<CoreReady> {
    const core = forkCore({
      file: this.opts.file,
      args: this.opts.args,
      init: this.opts.init(recoveredReason, choice),
      handlers: (child) => ({
        ...this.opts.handlers,
        "dbWorker.spawn": async (env) => this.dbWorkers.spawn(child, env),
        "dbWorker.kill": async (workerId) => this.dbWorkers.kill(workerId),
      }),
      onExit: (code, afterReady) => {
        if (this.child === core.child) {
          this.child = null;
          this.rpc = null;
        }
        // 起動の途中で終わった・終了の途中・自分で止めたときは作り直さない（作り直すときは呼んだ側が続ける）
        if (!afterReady || this.closing || this.state === "restarting") return;
        this.opts.log(`コアのプロセスが落ちました 終了コード ${code}`);
        void this.recover();
      },
    });
    this.child = core.child;
    this.rpc = core.rpc;
    this.exited = core.exited;
    for (const name of FORWARDED) core.rpc.on(name, (payload) => this.events.get(name)?.emit(payload));
    core.rpc.on("children", (note: ChildProcessNote) => applyChildNote(this.children, note));
    core.rpc.on("awake", (needs) => (this.lastAwake = needs));
    return core.ready.then((ready) => {
      // 入れ替えたかは DB の印で見る（頼んだ入れ替えのあとで失敗すると、次に起こしたコアが続きから進めて、頼んでいないのに入れ替わるため）
      const replaced = this.ready !== null && this.ready.databaseMark !== ready.databaseMark;
      this.ready = ready;
      this.corePid = ready.pid;
      this.watchdog.reset();
      this.watchdog.start();
      this.transition("ready");
      if (replaced) this.opts.onReplaced();
      return ready;
    });
  }

  /** 応答しないまま待つ（また 30 秒応答しなければ知らせる） */
  wait() {
    if (this.state !== "unresponsive") return;
    this.watchdog.reset();
    this.transition("waited");
  }

  /** 残った子を止める（親として確かめるのは落ちたコアと DB ワーカー。ワーカーも止める） */
  private async stopLeftovers() {
    const parents = [...(this.corePid !== null ? [this.corePid] : []), ...this.dbWorkers.pids()];
    this.dbWorkers.killAll();
    await stopLeftovers(this.children, parents, this.opts.host, this.opts.log);
  }

  /** 落ちたあと: 子を止め、待ってから作り直す（5 分に 3 回落ちたら止める） */
  private async recover() {
    this.watchdog.stop();
    this.lastAwake = null;
    const now = this.clock.now();
    this.crashTimes = [...this.crashTimes.filter((t) => now - t < CRASH_HISTORY_MS), now];
    const delay = restartDelay(this.crashTimes, now);
    this.transition(delay === null ? "gaveUp" : "restarting");
    await this.stopLeftovers();
    if (delay === null) {
      this.opts.log("コアが続けて落ちたので、作り直すのを止めました");
      return;
    }
    this.restartTimer = this.clock.setTimeout(() => void this.respawn("crash"), delay);
  }

  /**
   * 作り直す。DB が壊れているなどで選べるものがあれば、続けて落ちるのを待たずに聞く（同じ DB では何度起こしても同じなので）。
   * first を渡して入れ替えられなければ（控えを写せないなど。DB は元のまま）、元の DB で起こし直し、入れ替えられなかったわけを返す
   */
  private async respawn(reason: RecoveredReason, first: RestoreChoice | null = null): Promise<string | null> {
    this.restartTimer = null;
    let failed: string | null = null;
    for (let choice = first; !this.closing; ) {
      this.transition("restarting");
      try {
        await this.spawn(reason, choice);
        this.opts.log(choice ? "DB を入れ替えて、コアを作り直しました" : "コアを作り直しました");
        break;
      } catch (e) {
        this.opts.log(`コアを作り直せません: ${errorMessage(e)}`);
        const answer = await this.askAbout(e, false);
        // 古いコアの exit を確かめてから
        await this.exited;
        if (typeof answer !== "string") {
          choice = answer;
        } else if (answer === "unavailable" && choice) {
          failed = errorMessage(e);
          choice = null;
        } else {
          if (answer === "later") this.transition("gaveUp");
          // 起動の途中で終わった・失敗したのも、落ちた回数に数える
          else void this.recover();
          break;
        }
      }
    }
    return failed;
  }

  /** 使っている最中に DB を入れ替える: 終了と同じくコアに片付けさせてから（待つのは timeoutMs まで）、入れ替えて起こし直す。入れ替えられなければ、どうなったかの文を返す */
  async replace(choice: RestoreChoice, timeoutMs: number): Promise<string | null> {
    if (!(await this.stopReady("DB を入れ替えるので、コアを止めます", timeoutMs))) return "Kickoff のコアが動いていないので、いまは戻せません";
    const before = this.ready?.databaseMark;
    const failed = await this.respawn("quit", choice);
    if (failed === null || this.ready?.databaseMark !== before) return null;
    return (this.state as CoreState) === "ready" ? `控えに戻せなかったので、元のまま起動し直しました。${failed}` : `控えに戻せませんでした。${failed}`;
  }

  /** 動いているコアを、終了と同じく片付けさせてから起こし直す（起動のときにだけ行う処理を、もう一度流す）。起こせたら画面も読み込み直す。起こせなければ、そのわけを返す */
  async rerun(timeoutMs: number): Promise<string | null> {
    if (!(await this.stopReady("コアを止めて起こし直します", timeoutMs))) return "Kickoff のコアが動いていないので、いまは起動し直せません";
    const before = this.ready?.databaseMark;
    await this.respawn("quit");
    if ((this.state as CoreState) !== "ready") return "Kickoff のコアを起動し直せませんでした";
    // 失敗を聞かれて DB を入れ替えたなら、spawn がもう読み込み直している
    if (this.ready?.databaseMark === before) this.opts.onReplaced();
    return null;
  }

  /** 動いているコアを止めて、終わったのを確かめる（動いていなければ何もせず false） */
  private async stopReady(why: string, timeoutMs: number): Promise<boolean> {
    if (this.closing || this.state !== "ready" || !this.child) return false;
    const child = this.child;
    this.opts.log(why);
    this.transition("restarting");
    this.watchdog.stop();
    this.lastAwake = null;
    // DB を開いたままのコアを残して、次のコアを起こさない
    if ((await this.closeChild(child, timeoutMs)) === "terminated") await killCore(child, this.exited);
    await this.stopLeftovers();
    return true;
  }

  /** 利用者が起動し直す（止まった・応答しないとき）。動いているコアは止めて、終わったのを確かめてから作り直す */
  async restart() {
    if (this.closing || (this.state !== "failed" && this.state !== "unresponsive")) return;
    this.opts.log(`利用者がコアを起動し直します（${this.state}）`);
    this.crashTimes = [];
    this.clock.clearTimeout(this.restartTimer);
    this.transition("restarting");
    this.watchdog.stop();
    if (this.child) await killCore(this.child, this.exited);
    await this.stopLeftovers();
    await this.respawn("crash");
  }

  /** 終了: close を頼み、exit を待つ。timeoutMs を過ぎたら kill（SIGTERM）して待たずに返す。どう終わったかを返す（終了の記録に書く） */
  async close(timeoutMs: number): Promise<CoreCloseResult> {
    this.closing = true;
    this.watchdog.stop();
    this.clock.clearTimeout(this.restartTimer);
    const result = this.child ? await this.closeChild(this.child, timeoutMs) : "none";
    this.dbWorkers.killAll();
    return result;
  }

  private async closeChild(child: UtilityProcess, timeoutMs: number): Promise<CoreCloseResult> {
    const deadline = this.clock.now() + timeoutMs;
    await Promise.race([this.call("close").catch(() => {}), this.clock.sleep(timeoutMs)]);
    const done = await Promise.race([this.exited.then(() => true), this.clock.sleep(Math.max(0, deadline - this.clock.now())).then(() => false)]);
    if (done) return "exited";
    child.kill();
    return "terminated";
  }
}
