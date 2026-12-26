// DB の控えを、前の控えから TAKE_EVERY_MS たつごとに取る（日付で区切ると、夜中の前後に続けて 2 つ取ることがある）。
// 壊れている・何日も取れていないときは、画面に知らせる（何を知らせるかは health.ts）
import fs from "node:fs";
import path from "node:path";
import type { DbBackupNotice } from "@shared/dbBackup/types";
import type { TimerHandle } from "@/foundation/core/clock";
import { lastBackupAt, takeBackup, type BackupJob, type BackupResult } from "@/foundation/core/db/backup";
import { DB_BACKUPS_FOLDER } from "@/foundation/core/db/db";
import type { Kernel } from "@/foundation/core/kernel";
import { createPoller, type Poller } from "@/foundation/core/watch/poller";
import { isDamaged, noticeOf } from "./health";
import { HealthStore } from "./healthStore";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** 起動の直後の読み込みと重ねない */
const FIRST_RUN_MS = MINUTE;
/** 取る時間が来たかを見る間隔（取れなかったときに、また試す間隔も） */
const CHECK_MS = HOUR;
/** 控えを取る間隔。毎日ほぼ同じ時刻に使っても 1 日 1 回取れるよう、24 時間より短くする */
const TAKE_EVERY_MS = 20 * HOUR;

export class BackupKeeper {
  private readonly poller: Poller;
  private readonly health: HealthStore;
  private readonly stopping = new AbortController();
  private first: TimerHandle | null = null;
  private running: Promise<unknown> | null = null;
  /** 最後に画面へ知らせた中身（変わったときだけ知らせる） */
  private announced: string;

  constructor(
    private readonly k: Pick<Kernel, "db" | "bus" | "clock" | "log"> & { paths: Pick<Kernel["paths"], "dataDir" | "databaseId"> },
    /** DB のファイルと、控えを取る別スレッドのファイル */
    private readonly source: Pick<BackupJob, "file" | "workerFile">,
  ) {
    this.health = new HealthStore(k.db, () => k.clock.now(), (e) => k.log.warn("DB の控えの様子を書けませんでした", e));
    this.announced = JSON.stringify(this.notice());
    this.poller = createPoller({ intervalMs: CHECK_MS, clock: k.clock, run: () => this.runOnce(), onError: (e) => k.log.warn("DB の控えを取れませんでした", e) });
  }

  start(): void {
    this.first = this.k.clock.setTimeout(() => void this.poller.refresh(), FIRST_RUN_MS);
    this.poller.start();
  }

  /** 取っている途中なら、別スレッドが終わるまで待つ（その接続を残したまま DB を閉じない） */
  async stop(): Promise<void> {
    this.poller.stop();
    this.k.clock.clearTimeout(this.first);
    this.stopping.abort();
    await this.running;
  }

  /** いま画面に出す知らせ（なければ null） */
  notice(): DbBackupNotice | null {
    return noticeOf(this.health.get(), { now: this.k.clock.now(), last: this.last(), since: this.since() });
  }

  /** 知らせを閉じる（直っていなければ、1 日たつとまた出る） */
  dismiss(): void {
    this.health.set({ dismissedAt: this.k.clock.now() });
    this.announce();
  }

  /** 壊れているのを見つけていて、そのあとによい控えを取れていない */
  damaged(): boolean {
    return isDamaged(this.health.get(), this.last());
  }

  private async runOnce(): Promise<void> {
    if (this.stopping.signal.aborted) return;
    if (this.due()) {
      const taking = this.take();
      this.running = taking;
      const result = await taking;
      // 終わるときに止めた分は、失敗として残さない
      if (this.stopping.signal.aborted) return;
      this.settle(result);
    }
    // 取る時間でなくても、閉じてから 1 日たった知らせをまた出す
    this.announce();
  }

  private last(): number | null {
    const { dataDir, databaseId } = this.k.paths;
    return lastBackupAt(dataDir, databaseId, this.k.clock.now());
  }

  /** 控えを取り始めた時刻（置き場を作った時刻） */
  private since(): number | null {
    return fs.statSync(path.join(this.k.paths.dataDir, DB_BACKUPS_FOLDER), { throwIfNoEntry: false })?.birthtimeMs ?? null;
  }

  /** 壊れているのを見つけたあとも同じだけ空ける（大きな DB を 1 時間ごとに写さない） */
  private due(): boolean {
    const latest = Math.max(this.health.get().damagedAt ?? -Infinity, this.last() ?? -Infinity);
    return this.k.clock.now() - latest >= TAKE_EVERY_MS;
  }

  private take(): Promise<BackupResult> {
    const { db, clock, paths } = this.k;
    return takeBackup({ ...this.source, db, dataDir: paths.dataDir, databaseId: paths.databaseId, now: clock.now(), signal: this.stopping.signal });
  }

  private settle(result: BackupResult): void {
    if (result.kind === "taken") {
      this.health.set({ damagedAt: null, dismissedAt: null, failure: null });
    } else if (result.kind === "damaged") {
      this.k.log.error(`DB が壊れています（控えにせず、前の控えを残します）: ${result.detail}`);
      // 「控えを取れない」を閉じていても、新しく見つけた壊れはすぐ知らせる
      const known = this.damaged();
      this.health.set({ damagedAt: this.k.clock.now(), failure: null, ...(known ? {} : { dismissedAt: null }) });
    } else {
      this.k.log.warn(`DB の控えを取れませんでした: ${result.message}`);
      this.health.set({ failure: result.message });
    }
  }

  private announce(): void {
    const now = JSON.stringify(this.notice());
    if (now === this.announced) return;
    this.announced = now;
    this.k.bus.publish({ type: "db_backup" });
  }
}
