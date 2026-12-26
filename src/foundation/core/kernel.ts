// コアの土台の束（Kernel）。機能はこれと下の機能の API を受けて作る（組み立ては @/app/core/startCore.ts）。
// 開くのは createKernel（保存先 → Bus → 子プロセスの知らせ → DB）、閉じるのは closeKernel（HTTP を止めたあと）
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Bus } from "./bus";
import { systemClock, type Clock } from "./clock";
import { DB_FILE, openDb, readDatabaseId, type Migration } from "@/foundation/core/db/db";
import { createReclaimer, type DbReclaimer } from "@/foundation/core/db/reclaim";
import { createSecretStore, type SecretStore } from "@/foundation/core/settings/secretStore";
import { openAppSettings, type SettingsStore } from "@/foundation/core/settings/settingsStore";
import type { AppSettings, SettingsPatch, SettingTable } from "@shared/foundation/contract/settings";
import type { HostPlatform } from "@/foundation/core/platform/types";
import { setChildProcessReporter, type ChildProcessNote } from "@/foundation/core/system/childProcesses";
import { runCommand } from "@/foundation/core/system/exec";
import { stopAllStreams, streamCommand } from "@/foundation/core/system/stream";
import { createWorkplaceKit, type WorkplaceKit } from "@/foundation/core/workplace/kit";

/** 外部コマンド（終わるまで待つ run・流れ続ける stream・流れ続けているものを全部止める stopAllStreams） */
export interface Exec {
  run: typeof runCommand;
  stream: typeof streamCommand;
  stopAllStreams: typeof stopAllStreams;
}

export interface CorePaths {
  /** 保存先（Kickoff / Kickoff Dev） */
  readonly dataDir: string;
  readonly port: number;
  /** 待ち受けるアドレス（既定 127.0.0.1） */
  readonly host: string;
  /** 製品版の画面（開発は null） */
  readonly staticDir: string | null;
  /** 同梱した draw.io の編集画面のファイルの置き場（webapp。渡されなければ null で、編集画面の部品はどれも 404） */
  readonly drawioEditorDir: string | null;
  /** platform.appDataRoot と同じ */
  readonly appDataRoot: string;
  /** meta の database_id */
  readonly databaseId: string;
}

/** コアの記録（頭に [core] を付けて出す） */
export interface Log {
  info(msg: string): void;
  warn(msg: string, e?: unknown): void;
  error(msg: string, e?: unknown): void;
}

export interface Kernel {
  readonly clock: Clock;
  readonly bus: Bus;
  readonly db: DatabaseSync;
  /** 消したあとの DB の空きを Mac に返す（たくさん消した機能が request を呼ぶ） */
  readonly reclaim: DbReclaimer;
  readonly exec: Exec;
  /** 機能に依らない OS の API（機能だけが使う値は組み立てが機能へ渡す） */
  readonly platform: HostPlatform;
  readonly paths: CorePaths;
  /** アプリ全体の設定（既定 ＋ 保存した値。知らないキーは返さない） */
  readonly settings: SettingsStore<AppSettings, SettingsPatch>;
  /** 秘密の値（API キー・DB のパスワードなど。名前の形は使う機能が決める。設定・SSE・API の応答には出さない） */
  readonly secrets: SecretStore<string>;
  readonly log: Log;
  /** 作業場所の登録先（上の機能が関数を登録する。workplace/kit.ts） */
  readonly workplace: WorkplaceKit;
}

export interface KernelOptions {
  dataDir: string;
  port: number;
  host?: string;
  staticDir?: string;
  drawioEditorDir?: string;
  platform: HostPlatform;
  /** 既定 systemClock（テストは manualClock を渡せる） */
  clock?: Clock;
  /** 起こした子プロセスの知らせ（コアのプロセスがメインへ送る。system/childProcesses.ts） */
  onChildProcess?: (note: ChildProcessNote) => void;
  /** DB のファイル（既定は保存先の kickoff.db。テストは ":memory:"） */
  dbFile?: string;
  /** 版をそろえる前の写しの置き場（既定は DB の隣の before-update。控えに戻したときは分ける） */
  migrationBackup?: string;
  /** 前からの DB の 1 回だけの詰め直しを始める前に呼ぶ（db/autoVacuum.ts。終わるまでコアは答えない） */
  onCompacting?: () => void;
  /** スキーマの版（組み立てが全部の機能の版を並べて渡す。@/app/core/migrations.ts） */
  migrations: readonly Migration[];
  /** 設定の表（組み立てが全部の機能の表を束ねて渡す。@/app/shared/settings.ts の ALL_SETTINGS） */
  settings: SettingTable;
}

const consoleLog: Log = {
  info: (msg) => console.log(`[core] ${msg}`),
  warn: (msg, e) => (e === undefined ? console.warn(`[core] ${msg}`) : console.warn(`[core] ${msg}`, e)),
  error: (msg, e) => (e === undefined ? console.error(`[core] ${msg}`) : console.error(`[core] ${msg}`, e)),
};

/** 子プロセスの知らせを渡した Kernel（閉じるときにその知らせを外す） */
const reporting = new WeakSet<Kernel>();

/** 土台を開く: 保存先を作る → Bus → 子プロセスの知らせ → DB を開いて版をそろえる（版は opts.migrations）→ 土台の店（設定（表は opts.settings）・秘密の値・DB の ID） */
export function createKernel(opts: KernelOptions): Kernel {
  fs.mkdirSync(opts.dataDir, { recursive: true });
  const bus = new Bus();
  if (opts.onChildProcess) setChildProcessReporter(opts.onChildProcess);
  const db = openDb(opts.dbFile ?? path.join(opts.dataDir, DB_FILE), opts.migrations, opts.migrationBackup, opts.onCompacting);
  const databaseId = readDatabaseId(db);
  const clock = opts.clock ?? systemClock;
  const k: Kernel = {
    clock,
    bus,
    db,
    reclaim: createReclaimer({ db, clock, warn: consoleLog.warn }),
    exec: { run: runCommand, stream: streamCommand, stopAllStreams },
    platform: opts.platform,
    paths: { dataDir: opts.dataDir, port: opts.port, host: opts.host ?? "127.0.0.1", staticDir: opts.staticDir ?? null, drawioEditorDir: opts.drawioEditorDir ?? null, appDataRoot: opts.platform.appDataRoot, databaseId },
    settings: openAppSettings(db, opts.settings, (settings) => bus.publish({ type: "settings", settings })),
    secrets: createSecretStore(db),
    log: consoleLog,
    workplace: createWorkplaceKit(),
  };
  if (opts.onChildProcess) reporting.add(k);
  return k;
}

/** 土台を閉じる（DB の空きを返すのをやめる → Bus の工程にためたものを流す → DB を閉じる → 子プロセスの知らせを外す）。HTTP はその前に止める */
export function closeKernel(k: Kernel): void {
  k.reclaim.stop();
  k.bus.flush();
  k.db.close();
  if (reporting.has(k)) setChildProcessReporter(null);
}
