// 消したあとの DB の空きを、少しずつ Mac に返す（auto_vacuum = INCREMENTAL の DB だけ。autoVacuum.ts）。
// 丸ごと詰める VACUUM は 1 GB で数秒コアを止めるので使わず、1 回を 20ms ほどに分けて、間にほかの処理へ順番を渡す
import type { DatabaseSync } from "node:sqlite";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import { notSwitchedReason, reclaimsIncrementally } from "./autoVacuum";
import { errcodeOf, quoted } from "./damage";

/** 1 回に返すページ */
const STEP_PAGES = 256;
/** 何回ごとに WAL をファイルへ移すか（移すまでファイルは縮まず、WAL が伸びる） */
const STEPS_PER_CHECKPOINT = 4;
/** これより少ない空きは返さない（4 MB。すぐ次の記録に使う分を、返しては取り直すのを避ける） */
const MIN_FREE_PAGES = 1024;
/** ほかの接続が読んでいて進めないときに待つ間（倍ずつ延ばす） */
const WAIT_MS = { first: 1000, max: 30_000 };
/** 起動の直後の読み込みと重ねない（前に返し切れなかった分は、起動のあとにも返す） */
const FIRST_RUN_MS = 60_000;
/** SQLITE_BUSY・SQLITE_LOCKED（ほかの接続・同じ接続の読みかけの行） */
const BLOCKED = [5, 6];

/**
 * idle = 返すものがない / queued = 空きは多いが、まだ返し始めていない（起動の少しあとか、次に頼まれたとき） / running = 返している / waiting = ほかの接続が読み終えるのを待つ / held = 止める理由がある（DB の壊れ）/
 * no_space・unsupported = まだ詰め直せていない（autoVacuum.ts。ディスクの空きが足りない・そのほか）/ failed = 失敗して止めた
 */
export type ReclaimState = "idle" | "queued" | "running" | "waiting" | "held" | "no_space" | "unsupported" | "failed";

export interface ReclaimStatus {
  state: ReclaimState;
  /** まだ Mac に返していない空き */
  freeBytes: number;
}

/** 返す前に、消した行の跡をまとめて空きを増やす手順（区切りごとに yield する） */
export type ShrinkStep = () => Iterable<void>;

export interface DbReclaimer {
  /** 起動の少しあとに 1 回返す */
  start(): void;
  /** 空きがあれば返し始める（返している途中なら、終わったあとにもう 1 回見る） */
  request(): void;
  addShrinkStep(step: ShrinkStep): void;
  /** true の間は始めない（次の request か起動でまた見る） */
  addHold(held: () => boolean): void;
  /** 様子が変わったとき・少し返すごとに呼ぶ */
  onChange(fn: () => void): void;
  status(): ReclaimStatus;
  /** いま返している分が終わるまで（返していなければすぐ） */
  settled(): Promise<void>;
  /** やめる（1 回分は同期で終わるので、待たずに DB を閉じてよい） */
  stop(): void;
}

export interface ReclaimDeps {
  db: DatabaseSync;
  clock: Pick<Clock, "sleep" | "setTimeout" | "clearTimeout">;
  warn(message: string, e: unknown): void;
}

export function createReclaimer({ db, clock, warn }: ReclaimDeps): DbReclaimer {
  const steps: ShrinkStep[] = [];
  const holds: (() => boolean)[] = [];
  const listeners: (() => void)[] = [];
  const stopping = new AbortController();
  let state: ReclaimState = "idle";
  let running: Promise<void> | null = null;
  let again = false;
  let first: TimerHandle | null = null;

  /** 返せる形になっていない理由（返せるなら null） */
  const blocked = (): ReclaimState | null => (reclaimsIncrementally(db) ? null : notSwitchedReason(db) === "no_space" ? "no_space" : "unsupported");
  const pragma = (name: "freelist_count" | "page_size") => (db.prepare(`PRAGMA ${name}`).get() as Record<string, number>)[name] ?? 0;
  const enough = () => pragma("freelist_count") >= MIN_FREE_PAGES;
  const announce = () => listeners.forEach((fn) => fn());
  const become = (next: ReclaimState) => {
    if (state === next) return;
    state = next;
    announce();
  };
  /** 進めるまで、間を延ばしながら繰り返す（返す量もここで止まるので、読まれている間に WAL が伸び続けない） */
  const insist = async (fn: () => boolean) => {
    for (let wait = WAIT_MS.first; !unblocked(fn); wait = Math.min(wait * 2, WAIT_MS.max)) {
      become("waiting");
      await clock.sleep(wait, stopping.signal);
    }
    become("running");
  };
  /** 別の接続が読んでいると、失敗にならずに busy = 1 が返る */
  const checkpoint = () => (db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy: number }).busy === 0;

  const shrink = async () => {
    for (const step of steps) {
      for (const _ of step()) await clock.sleep(0, stopping.signal);
    }
  };
  const giveBack = async () => {
    while (enough()) {
      for (let i = 0; i < STEPS_PER_CHECKPOINT; i++) {
        // prepare().get() では 1 ページしか返らない
        await insist(() => (db.exec(`PRAGMA incremental_vacuum(${STEP_PAGES})`), true));
        await clock.sleep(0, stopping.signal);
      }
      await insist(checkpoint);
      announce();
    }
  };
  const run = async () => {
    do {
      again = false;
      if (holds.some((held) => held())) return become("held");
      if (!enough()) break;
      become("running");
      await shrink();
      await giveBack();
    } while (again);
    become("idle");
  };
  const request = () => {
    if (stopping.signal.aborted) return;
    again = true;
    if (running) return;
    const reason = blocked();
    if (reason) return become(reason);
    running = run()
      .catch((e: unknown) => {
        if (stopping.signal.aborted) return;
        warn("データベースの空きを Mac に返せませんでした", e);
        become("failed");
      })
      .finally(() => (running = null));
  };

  return {
    start: () => void (first = clock.setTimeout(request, FIRST_RUN_MS)),
    request,
    addShrinkStep: (step) => void steps.push(step),
    addHold: (held) => void holds.push(held),
    onChange: (fn) => void listeners.push(fn),
    status: () => ({ state: blocked() ?? (state === "idle" && enough() ? "queued" : state), freeBytes: pragma("freelist_count") * pragma("page_size") }),
    settled: async () => {
      while (running) await running;
    },
    stop() {
      clock.clearTimeout(first);
      stopping.abort();
    },
  };
}

/** fn の答え（ほかの読みかけに阻まれた失敗は false。ほかの失敗は投げる） */
function unblocked(fn: () => boolean): boolean {
  try {
    return fn();
  } catch (e) {
    const code = errcodeOf(e);
    if (code !== null && BLOCKED.includes(code & 0xff)) return false;
    throw e;
  }
}

/** 1 回にまとめる検索の索引のページ */
const MERGE_PAGES = 64;

/**
 * 全文検索（FTS5）の索引をまとめる手順。索引は行を消しても縮まず、消した印が足されるだけなので、まとめて初めて空きになる。
 * 初めの 1 回を負の数で呼ぶと全部がまとめる対象になり、続きを正の数で呼ぶ（optimize を小分けにする FTS5 の使い方。書き換わる行が 2 より少なければ済み）
 */
export function* mergeSearchIndex(db: Pick<DatabaseSync, "prepare">, table: string): Generator<void> {
  const name = quoted(table);
  const total = db.prepare("SELECT total_changes() AS n");
  const merge = db.prepare(`INSERT INTO ${name}(${name}, rank) VALUES ('merge', ?)`);
  const changes = () => (total.get() as { n: number }).n;
  for (let pages = -MERGE_PAGES; ; pages = MERGE_PAGES) {
    const before = changes();
    merge.run(pages);
    if (pages > 0 && changes() - before < 2) return;
    yield;
  }
}
