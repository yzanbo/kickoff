// DB ワーカーの中身: 頼みを受けて、名前ごとの接続（session）で流す。プロセスとのつなぎは main.ts（テストでは同じプロセスで使う）
import { errorMessage } from "@shared/foundation/errors";
import { parseSession } from "@shared/database/session";
import { DB_SESSION_IDLE_MS } from "@shared/database/types";
import { DbWorkerError, type DbTarget, type WorkerMethod, type WorkerMethods, type WorkerRequest, type WorkerResponse } from "@shared/database/workerProtocol";
import { erSchema } from "./common";
import { openVia, testTarget } from "./connect";
import type { DbDriver } from "./driver";
import { createPrep, type EmitRun } from "./prep";
import { createTunnels } from "./tunnel";
import { exportQuery } from "./csvExport";
import { CHANGES_GONE, commitTransaction, SessionError, watchTransaction } from "./transaction";

/** 当たった行の数が違うときの文 */
function expectError(index: number, affected: number) {
  return affected === 0
    ? `${index + 1} 番目の変更の行が見つかりません（ほかで変わったか、消えたのかもしれません）。すべて取り消しました`
    : `${index + 1} 番目の変更が ${affected} 行に当たりました（行を 1 つに決められません）。すべて取り消しました`;
}

/** 文をまとめて 1 つのトランザクションで流す（失敗・当たった行の数の違いで、すべて取り消す） */
async function applyStatements(d: DbDriver, statements: WorkerMethods["apply"]["params"]["statements"]) {
  const started = performance.now();
  if (d.inTransaction()) throw new Error("トランザクションの途中なので保存できません");
  await d.execute("BEGIN", []);
  const affected: number[] = [];
  try {
    for (const [i, s] of statements.entries()) {
      let n: number;
      try {
        n = await d.execute(s.sql, s.params);
      } catch (e) {
        throw new Error(`${i + 1} 番目の変更で失敗しました。すべて取り消しました: ${errorMessage(e)}`);
      }
      if (s.expect !== null && n !== s.expect) throw new Error(expectError(i, n));
      affected.push(n);
    }
    await d.execute("COMMIT", []);
  } catch (e) {
    await d.execute("ROLLBACK", []).catch(() => {});
    throw e;
  }
  return { affected, duration_ms: performance.now() - started };
}

/** 使っていない接続を見る間隔 */
export const IDLE_SWEEP_MS = 60_000;

interface OpenSession {
  driver: DbDriver;
  /** 最後に使った時刻（使っていない接続を閉じる） */
  usedAt: number;
  /** 使っている SSH トンネル（なければ null） */
  tunnel: string | null;
  /** つないだ先の指紋（変わったら、トランザクションの途中でなければつなぎ直す） */
  fingerprint: string;
}

/** 接続（セッション）の名前から、どの接続のものか（分からなければ null） */
const connectionIdOfSession = (name: string): number | null => parseSession(name)?.connectionId ?? null;

type Handlers = { [M in WorkerMethod]: (params: WorkerMethods[M]["params"], id: number) => Promise<WorkerMethods[M]["result"]> };

/** ワーカーの中身（頼みを流す handle・止める cancel・使っていない接続を閉じる closeIdle・すべて閉じる closeAll） */
export function createWorkerHandler(emit: EmitRun = () => {}, opts: { sessionIdleMs?: number; now?: () => number } = {}) {
  const sessionIdleMs = opts.sessionIdleMs ?? DB_SESSION_IDLE_MS;
  const now = opts.now ?? Date.now;
  const sessions = new Map<string, OpenSession>();
  const prep = createPrep(emit);
  const tunnels = createTunnels({
    onCommandRun: (spec, ok) => emit({ event: "prep_run", connection_id: spec.connection_id, kind: "tunnel", command: spec.command, ok }),
  });
  /** 名前の接続を覚えから外して閉じ、使っていたトンネルを返す（閉じたことをコアに知らせる。接続の状態の知らせ） */
  const dropSession = async (name: string) => {
    const open = sessions.get(name);
    if (!open) return false;
    sessions.delete(name);
    emit({ event: "session", name, open: false });
    await open.driver.close().catch(() => {});
    if (open.tunnel) tunnels.release(open.tunnel);
    return true;
  };
  /** 流している頼み（id → 使っている接続。止めるときに使う） */
  const running = new Map<number, DbDriver>();
  /** 受けてまだ終わっていない頼みの id と、順番・つなぐのを待つ間に止めた頼みの id（流さない） */
  const pending = new Set<number>();
  const cancelled = new Set<number>();
  /** 止めるよう DB に頼んでいる途中の接続（済んだら解ける。失敗しても投げない） */
  const cancelling = new Map<DbDriver, Promise<void>>();

  /** 接続を使う頼みのうち、順番・つなぐのを待っているもの（id → 接続の名前と、待つ間に閉じたか） */
  const waiting = new Map<number, { name: string; closed: boolean }>();
  /** 当たる名前の接続をすべて閉じ、閉じた数を返す。待っている頼みも流さない（つながったあとに流すと、切ったはずの接続で書き込む） */
  const closeWhere = async (matches: (name: string) => boolean) => {
    for (const w of waiting.values()) if (matches(w.name)) w.closed = true;
    const names = [...sessions.keys()].filter(matches);
    for (const name of names) await dropSession(name);
    return names.length;
  };

  /** 名前の接続を返す（なければ開く。つなぐ先が変わっていれば、トランザクションの途中でなければ開き直す）。check は、つながったあとに使ってよいかを見て、だめなら投げる */
  const sessionOf = async (name: string, target: DbTarget, check: () => void): Promise<DbDriver> => {
    const fingerprint = JSON.stringify(target);
    const open = sessions.get(name);
    if (open && open.fingerprint === fingerprint && open.driver.alive()) {
      open.usedAt = now();
      return open.driver;
    }
    if (open) {
      if (open.driver.alive() && open.driver.inTransaction()) throw new Error("トランザクションの途中なので、つなぎ方を変えられません。先にコミットか取り消しをしてください");
      const lost = open.driver.inTransaction();
      await dropSession(name);
      // 使っていない間に切れて、トランザクションごと消えた。つなぎ直して流すと、この文だけがコミットされる
      if (lost) throw new SessionError(`DB との接続が切れていたので、流しませんでした。${CHANGES_GONE}`, false);
    }
    const { driver, tunnel } = await openVia(target, tunnels, prep);
    try {
      check();
    } catch (e) {
      await driver.close().catch(() => {});
      if (tunnel) tunnels.release(tunnel);
      throw e;
    }
    sessions.set(name, { driver, tunnel, fingerprint, usedAt: now() });
    emit({ event: "session", name, open: true });
    return driver;
  };
  /** コミット・取り消しに使う、つながっている接続（なければ null。切れていれば閉じる） */
  const existing = async (name: string) => {
    const open = sessions.get(name);
    if (!open) return null;
    open.usedAt = now();
    // 前の文を止める頼みが遅れて届くと、コミットが止まる
    await cancelling.get(open.driver);
    if (open.driver.alive()) return open.driver;
    await dropSession(name);
    return null;
  };

  /** 接続ごとの頼みの列（前の頼みが終わってから次を流す） */
  const queues = new Map<string, Promise<unknown>>();
  /**
   * 同じ名前の接続への頼みを 1 つずつ流す。木の階層・テーブルのタブは同時に頼むので、並べると、まだない接続を
   * それぞれ開いて 1 本が閉じられずに残り、1 本の接続（pg・mysql2）に文を重ねて送ることになる
   */
  const serial = <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const next = (queues.get(name) ?? Promise.resolve()).then(fn, fn);
    const tail = next.catch(() => {});
    queues.set(name, tail);
    void tail.then(() => {
      if (queues.get(name) === tail) queues.delete(name);
    });
    return next;
  };
  /** 接続を使う頼み（流している間は止められるよう覚える） */
  const use = <T>(id: number, name: string, target: DbTarget, fn: (d: DbDriver) => Promise<T>) => {
    const wait = { name, closed: false };
    waiting.set(id, wait);
    const orClosed = () => {
      if (wait.closed) throw new Error("接続を切ったので、流しませんでした");
    };
    const orStopped = () => {
      orClosed();
      if (cancelled.delete(id)) throw new Error("止めました");
    };
    return serial(name, async () => {
      orStopped();
      const driver = await sessionOf(name, target, orClosed);
      // 前の文を止める頼みが、入れ違いに終わった文のあとに届くと、この文が止まる
      await cancelling.get(driver);
      // つなぐのを待つ間に止めた（つないだあとに流すと、止めたはずの文が書き込む）
      orStopped();
      waiting.delete(id);
      running.set(id, driver);
      try {
        return await watchTransaction(driver, () => fn(driver));
      } finally {
        // 流している途中に切れたことは、いまの失敗で伝わる（残すと、次の文も断ってしまう）
        if (!driver.alive()) await dropSession(name);
      }
    });
  };

  const handlers: Handlers = {
    test: async ({ target }) => ({ server_version: await testTarget(target, tunnels, prep) }),
    databases: (p, id) => use(id, p.session, p.target, (d) => d.databases()),
    schemas: (p, id) => use(id, p.session, p.target, (d) => d.schemas(p.database)),
    objects: (p, id) => use(id, p.session, p.target, (d) => d.objects(p.path)),
    table: (p, id) => use(id, p.session, p.target, (d) => d.table(p.path, p.name)),
    definition: (p, id) => use(id, p.session, p.target, (d) => d.definition(p.path, p.kind, p.name)),
    er: (p, id) => use(id, p.session, p.target, (d) => erSchema(d, p.path, p.names)),
    rows: (p, id) => use(id, p.session, p.target, (d) => d.rows(p.path, p.name, p.sort, p.offset, p.limit, p.filter, p.detail)),
    count: (p, id) => use(id, p.session, p.target, async (d) => ({ count: await d.count(p.path, p.name, p.filter) })),
    outline: (p, id) => use(id, p.session, p.target, (d) => d.outline(p.path)),
    query: (p, id) => use(id, p.session, p.target, (d) => d.query(p.sql, p.max_rows, p.skip ?? 0)),
    export: (p, id) => use(id, p.session, p.target, (d) => exportQuery(d, p.sql, p.file, p.head_rows)),
    apply: (p, id) => use(id, p.session, p.target, (d) => applyStatements(d, p.statements)),
    commit: ({ session }) =>
      serial(session, async () => {
        const driver = await existing(session);
        // 何もせずに済んだと返すと、消えた変更をコミットできたように見える
        if (!driver) throw new SessionError("DB との接続が閉じていたので、コミットできません。コミットしていない変更は、取り消されました", false);
        try {
          await commitTransaction(driver);
        } finally {
          if (!driver.alive()) await dropSession(session);
        }
        return { in_transaction: driver.inTransaction() };
      }),
    rollback: ({ session }) =>
      serial(session, async () => {
        const driver = await existing(session);
        // 閉じた・切れた接続の変更は、DB の側でもう取り消されている
        if (!driver) return { in_transaction: false };
        // 取り消す途中に切れても、変更は残らない
        await driver.rollback().catch((e: unknown) => {
          if (driver.alive()) throw e;
        });
        if (driver.alive()) return { in_transaction: driver.inTransaction() };
        await dropSession(session);
        return { in_transaction: false };
      }),
    // 閉じるのは待たない（流している文ごと閉じる）
    close: async ({ session }) => ({ closed: (await closeWhere((name) => name === session)) > 0 }),
    closeMatching: async ({ prefixes, cleanup_for }) => {
      const closed = await closeWhere((name) => prefixes.some((p) => name.startsWith(p)));
      if (cleanup_for !== undefined) await prep.cleanup(cleanup_for);
      return { closed };
    },
    prepare: async (p) => prep.prepare(p),
    prepState: async ({ connection_id }) => prep.state(connection_id),
    prepCancel: async ({ connection_id }) => prep.cancel(connection_id),
    shutdown: async ({ idle }) => {
      // 準備のコマンド（SSO のログインなど）は頼みのないまま長く流れるので、使っていないからと止めない
      if (idle && prep.busy()) return { done: false };
      await closeAll();
      return { done: true };
    },
  };

  /** すべての接続とトンネルを閉じ、準備した接続の後片付けを流す */
  async function closeAll() {
    await closeWhere(() => true);
    tunnels.closeAll();
    await prep.cleanupAll();
  }

  /**
   * sessionIdleMs のあいだ使わなかった接続を閉じ、トンネルも返す（流している最中・トランザクションの途中のものは残す。
   * 途中で切れたものも、次の文で変更が消えたことを知らせるまで残す）。
   * 閉じた接続の名前を返す
   */
  async function closeIdle(): Promise<string[]> {
    const busy = new Set([...running.values()]);
    const names = [...sessions.entries()]
      .filter(([, open]) => now() - open.usedAt >= sessionIdleMs && !busy.has(open.driver) && !open.driver.inTransaction())
      .map(([name]) => name);
    for (const name of names) await dropSession(name);
    // その接続の接続（セッション）がすべて閉じたら、準備の後片付けも流す（IP の許可などを開けっぱなしにしない。仕様の「何もしない状態で自動で切れたときも」）
    const closedIds = new Set(names.map(connectionIdOfSession).filter((id) => id !== null));
    const stillOpen = new Set([...sessions.keys()].map(connectionIdOfSession));
    for (const id of closedIds) if (!stillOpen.has(id) && !prep.state(id)?.running) await prep.cleanup(id);
    return names;
  }

  return {
    closeIdle,
    async handle(req: WorkerRequest): Promise<WorkerResponse> {
      pending.add(req.id);
      try {
        const result = await (handlers[req.method] as (p: unknown, id: number) => Promise<unknown>)(req.params, req.id);
        return { id: req.id, ok: true, result };
      } catch (e) {
        const more = e instanceof SessionError ? { in_transaction: e.inTransaction } : e instanceof DbWorkerError && e.code ? { code: e.code } : {};
        return { id: req.id, ok: false, error: errorMessage(e), ...more };
      } finally {
        running.delete(req.id);
        pending.delete(req.id);
        waiting.delete(req.id);
        cancelled.delete(req.id);
      }
    },
    /** 流している頼みを止める（DB に止めるよう頼む。止められない種類は何もしない）。順番・つなぐのを待っている頼みは流さない */
    async cancel(id: number) {
      const driver = running.get(id);
      if (!driver) {
        if (pending.has(id)) cancelled.add(id);
        return;
      }
      // 止めている途中に重ねて頼まれても、頼みは 1 つ
      if (cancelling.has(driver)) return;
      // 止めるための接続に失敗したら、文は流れたまま（もう一度止められる）。投げるとワーカーごと落ち、ほかのタブのコミットしていない変更も消える
      const done = driver.cancel().catch(() => {});
      cancelling.set(driver, done);
      await done;
      cancelling.delete(driver);
    },
    closeAll,
  };
}
