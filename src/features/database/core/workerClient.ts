// コアの側の DB ワーカーの呼び手: 初めて頼んだときに起動し、頼みに番号を付けて送り、答えを待つ。何もしない状態が続いたら止める。
// ワーカーが落ちても、待っている頼みを失敗にするだけで、次の頼みで起動し直す（コアは落ちない）
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { errorMessage } from "@shared/foundation/errors";
import type { DbEngine } from "@shared/database/types";
import { DB_DIALECTS } from "@shared/database/dialect";
import { DbWorkerError, type WorkerEvent, type WorkerMessage, type WorkerMethod, type WorkerMethods, type WorkerResponse } from "@shared/database/workerProtocol";
import { systemClock, type Clock, type TimerHandle } from "@/foundation/core/clock";
import { reportChildProcess } from "@/foundation/core/system/childProcesses";

/** ワーカーとのつなぎ（別のプロセス・テストでは同じプロセス `testing/inProcessWorker.ts`。それはドライバを読むので、コアから import しない = コアの起動を遅くしない） */
export interface WorkerChannel {
  send(message: WorkerMessage): void;
  /** 答えと、ワーカーからの知らせ（流したコマンドの結果） */
  onMessage(fn: (res: WorkerResponse | WorkerEvent) => void): void;
  /** 止まった（自分で止めたときは呼ばない） */
  onExit(fn: (reason: string) => void): void;
  kill(): void;
}

/** 単体のコア・テストでの起動のしかた（node ＋ tsx。Electron のアプリはメインプロセスが utilityProcess でつなぐ WorkerChannel を startCore に渡す） */
export interface WorkerEntry {
  file: string;
  execArgv: string[];
}

/** 単体のコア（npm run daemon）・テストの起動のしかた（ソースの worker/main.ts を node ＋ tsx で動かす） */
export function devWorkerEntry(): WorkerEntry {
  return { file: fileURLToPath(new URL("../worker/main.ts", import.meta.url)), execArgv: ["--import", "tsx", "--disable-warning=ExperimentalWarning"] };
}

/** 別のプロセスで起動する（child_process.fork。Electron の実行ファイルを ELECTRON_RUN_AS_NODE で Node として動かす形は使わない。製品版は fuses で切るため） */
export function forkWorker(entry: WorkerEntry): WorkerChannel {
  const child = fork(entry.file, [], {
    execArgv: entry.execArgv,
    env: process.env,
    stdio: ["ignore", "inherit", "inherit", "ipc"],
    // 自分のプロセスグループにする（止めるときにグループごと送り、ワーカーが開いた SSH トンネルの ssh も残さない）
    detached: true,
  });
  let killed = false;
  return {
    send: (message) => {
      if (child.connected) child.send(message);
    },
    onMessage: (fn) => child.on("message", (m) => fn(m as WorkerResponse | WorkerEvent)),
    onExit: (fn) => {
      child.on("exit", (code, signal) => !killed && fn(signal ? `シグナル ${signal}` : `終了コード ${code}`));
      child.on("error", (e) => !killed && fn(errorMessage(e)));
    },
    kill: () => {
      killed = true;
      // ワーカーの JS で受けて止める頼みは使わない（SQLite の文を流している間は動けず、止められなくなる）。OS がグループごと止める
      try {
        if (child.pid) process.kill(-child.pid, "SIGTERM");
        else child.kill();
      } catch {
        child.kill();
      }
    },
  };
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (e: Error) => void;
  engine: DbEngine | null;
  signal: AbortSignal | null;
  /** 使う接続の名前（接続を使わない頼みは null） */
  session: string | null;
}

/** 頼みの引数から、使う接続の名前（接続を使わない頼みは null） */
const sessionIn = (params: unknown): string | null => (params as { session?: string }).session ?? null;

/** プロセスグループごと止める（ワーカーが起動した ssh・シェル。もう終わっていれば何もしない） */
export function killGroup(pid: number) {
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    // もう終わっている
  }
}

/** 何もしない状態がこれだけ続いたらワーカーを止める */
const IDLE_MS = 5 * 60_000;
/** 止める前の片付け（後片付けのコマンド）を待つ時間 */
const SHUTDOWN_MS = 30_000;

export class DbWorkerClient {
  private channel: WorkerChannel | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  /** トランザクションの途中の接続（あれば何もしなくても止めない。止めると取り消されるため） */
  private readonly inTransaction = new Set<string>();
  private idleTimer: TimerHandle | null = null;
  /** ワーカーが起動して、まだ動いている子のプロセス（ssh・シェル。ワーカーを止めるときに一緒に止める） */
  private readonly children = new Set<number>();
  /** ワーカーの中で開いている接続（セッション）の名前。ワーカーが止まったら、閉じた知らせを出して空にする */
  private readonly openSessions = new Set<string>();
  /** ワーカーからの知らせ（流したコマンドの結果・接続を開いた / 閉じた。コアが準備の記録に残し、接続の状態を数える） */
  onEvent: (event: WorkerEvent) => void = () => {};
  /** ワーカーが止まって、トランザクションごと消えた接続の名前（SQLite の文を止めた・ワーカーが落ちた。閉じた接続は含まない） */
  onTransactionsLost: (sessions: string[]) => void = () => {};

  constructor(
    private readonly spawn: () => WorkerChannel,
    private readonly idleMs = IDLE_MS,
    private readonly killChild: (pid: number) => void = killGroup,
    /** 使っていないので止めるまでの時計（既定は本物。タイマーは unref） */
    private readonly clock: Pick<Clock, "setTimeout" | "clearTimeout"> = systemClock,
  ) {}

  /** ワーカーが動いているか */
  get running() {
    return this.channel !== null;
  }

  /** ワーカーが起動して、まだ動いているシェル・ssh の数（ワーカーの知らせから。止めるときにグループごと止める相手） */
  get childCount() {
    return this.children.size;
  }

  /** 名前が prefix で始まる、トランザクションの途中の接続（接続を切る前の確かめ） */
  transactionsOf(prefix: string) {
    return [...this.inTransaction].filter((s) => s.startsWith(prefix));
  }

  /** トランザクションの途中か（SQL のタブのコミットしていない印。ワーカーが止まれば false） */
  isInTransaction(session: string) {
    return this.inTransaction.has(session);
  }

  private ensure(): WorkerChannel {
    if (this.channel) return this.channel;
    const channel = this.spawn();
    channel.onMessage((m) => {
      if (!("event" in m)) return this.settle(m);
      if (m.event === "ping") return channel.send({ pong: m.id });
      if (m.event === "session") {
        // 止めたワーカーの遅れて届いた知らせ（止めたときに全部閉じたことにしてある。受けると、つなぎ直した同じ名前の接続まで閉じたことになる）
        if (this.channel !== channel) return;
        // 閉じた接続のトランザクションは残らない（切れてつなぎ直すときも、ワーカーが先に閉じる）
        if (!m.open) this.inTransaction.delete(m.name);
        if (m.open) this.openSessions.add(m.name);
        else if (!this.openSessions.delete(m.name)) return;
        return this.onEvent(m);
      }
      if (m.event !== "child") return this.onEvent(m);
      if (m.alive) this.children.add(m.pid);
      else this.children.delete(m.pid);
      // ssh・シェルは別のプロセスグループなので、コアが落ちるとワーカーを止めても残る。メインにも知らせて覚えてもらう（system/childProcesses.ts）
      reportChildProcess({ pid: m.pid, group: true, kind: "dbWorkerChild", state: m.alive ? "started" : "exited" });
    });
    channel.onExit((reason) => {
      if (this.channel !== channel) return;
      this.channel = null;
      this.killChildren();
      this.dropSessions();
      this.failAll(`DB ワーカーが止まりました（${reason}）。もう一度試すと起動し直します`);
    });
    this.channel = channel;
    return channel;
  }

  private settle(res: WorkerResponse) {
    const p = this.pending.get(res.id);
    if (!p) return;
    this.pending.delete(res.id);
    if (!res.ok && p.session && res.in_transaction !== undefined) this.setTransaction(p.session, res.in_transaction);
    if (res.ok) p.resolve(res.result);
    else p.reject(new DbWorkerError(res.error, res.code));
    this.scheduleIdle();
  }

  private failAll(message: string) {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) p.reject(new Error(message));
  }

  private scheduleIdle() {
    this.clock.clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this.pending.size > 0 || !this.channel) return;
    this.idleTimer = this.clock.setTimeout(() => {
      if (this.pending.size === 0 && this.inTransaction.size === 0) void this.shutdown(undefined, { idle: true });
    }, this.idleMs);
  }

  /** 頼む（signal で止める。engine は止め方を決めるのに使う。SQLite はワーカーごと止める） */
  request<M extends WorkerMethod>(method: M, params: WorkerMethods[M]["params"], opts: { signal?: AbortSignal; engine?: DbEngine } = {}): Promise<WorkerMethods[M]["result"]> {
    // もう止めた頼みは送らない（止めた signal にリスナーを付けても呼ばれないので、流れてしまう）
    if (opts.signal?.aborted) return Promise.reject(new Error("止めました"));
    const channel = this.ensure();
    const id = this.nextId++;
    this.clock.clearTimeout(this.idleTimer);
    const promise = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, engine: opts.engine ?? null, signal: opts.signal ?? null, session: sessionIn(params) });
    });
    channel.send({ id, method, params });
    opts.signal?.addEventListener("abort", () => this.cancel(id), { once: true });
    return promise.then((result) => {
      this.track(method, params, result);
      return result as WorkerMethods[M]["result"];
    });
  }

  /** トランザクションの途中かを答えから覚える */
  private track(method: WorkerMethod, params: unknown, result: unknown) {
    if (method === "closeMatching") {
      const { prefixes } = params as WorkerMethods["closeMatching"]["params"];
      for (const s of [...this.inTransaction]) if (prefixes.some((p) => s.startsWith(p))) this.inTransaction.delete(s);
      return;
    }
    const session = sessionIn(params);
    if (!session) return;
    const state = method === "close" ? false : (result as { in_transaction?: boolean } | null)?.in_transaction;
    if (state !== undefined) this.setTransaction(session, state);
  }

  private setTransaction(session: string, state: boolean) {
    if (state) this.inTransaction.add(session);
    else this.inTransaction.delete(session);
  }

  /** もう止めた signal の頼みが、まだ流れていれば、もう一度止める（ワーカーが DB に止めるよう頼むのに失敗すると、流れたまま残る） */
  cancelAgain(signal: AbortSignal) {
    for (const [id, p] of this.pending) if (p.signal === signal) this.cancel(id);
  }

  /** 流している頼みを止める（SQLite は文を流している間ワーカーが受け取れないので、ワーカーごと止めて起動し直す） */
  private cancel(id: number) {
    const p = this.pending.get(id);
    if (!p || !this.channel) return;
    if (p.engine && DB_DIALECTS[p.engine].cancel === "kill_worker") {
      this.pending.delete(id);
      p.reject(new Error("止めました"));
      this.stop("止めた文と同じ DB ワーカーで動いていたため、途中の頼みも止めました（SQLite の文は、ワーカーごと止めて止めます）");
      return;
    }
    this.channel.send({ cancel: id });
  }

  /** 片付けてから止める（接続を閉じ、準備した接続の後片付けのコマンドを流すのを待つ。待ちきれなければそのまま止める）。
   * idle（使っていないので止める）は、ワーカーが準備を流していれば止めずに、また待つ */
  async shutdown(message?: string, { idle = false } = {}) {
    if (!this.channel) return;
    const shutdownId = this.nextId;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      this.request("shutdown", { idle }).catch(() => null),
      new Promise<null>((r) => {
        timer = setTimeout(() => r(null), SHUTDOWN_MS);
      }),
    ]);
    clearTimeout(timer);
    if (result?.done === false) return this.scheduleIdle();
    // 片付けている間に新しい頼みが来たら止めない（ワーカーは頼みに応じてつなぎ直す）
    if ([...this.pending.keys()].some((id) => id > shutdownId)) return;
    this.stop(message);
  }

  /** ワーカーを止める（待っている頼みは失敗にする） */
  stop(message = "DB ワーカーを止めました") {
    this.clock.clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const channel = this.channel;
    this.channel = null;
    channel?.kill();
    this.killChildren();
    this.dropSessions();
    this.failAll(message);
  }

  /** ワーカーが止まったので、開いていた接続をすべて閉じたことにする（消えたトランザクションと一緒に知らせる） */
  private dropSessions() {
    const lost = [...this.inTransaction];
    this.inTransaction.clear();
    if (lost.length > 0) this.onTransactionsLost(lost);
    const names = [...this.openSessions];
    this.openSessions.clear();
    for (const name of names) this.onEvent({ event: "session", name, open: false });
  }

  /** ワーカーが残した子のプロセスを止める（ワーカーが落ちた・止めたとき） */
  private killChildren() {
    for (const pid of this.children) {
      this.killChild(pid);
      reportChildProcess({ pid, group: true, kind: "dbWorkerChild", state: "exited" });
    }
    this.children.clear();
  }
}
