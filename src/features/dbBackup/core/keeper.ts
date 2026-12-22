// DB の控えを、前の控えから TAKE_EVERY_MS たつごとに取る（日付で区切ると、夜中の前後に続けて 2 つ取ることがある）
import type { Kernel } from "@/foundation/core/kernel";
import type { TimerHandle } from "@/foundation/core/clock";
import { createPoller, type Poller } from "@/foundation/core/watch/poller";
import { lastBackupAt, takeBackup, type BackupJob, type BackupResult } from "@/foundation/core/db/backup";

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
  private readonly stopping = new AbortController();
  private first: TimerHandle | null = null;
  private running: Promise<unknown> | null = null;
  /** 壊れているのを見つけた時刻（次に調べるのも TAKE_EVERY_MS あと。大きな DB を 1 時間ごとに写さない） */
  private damagedAt: number | null = null;

  constructor(
    private readonly k: Pick<Kernel, "db" | "clock" | "log" | "paths">,
    /** DB のファイルと、控えを取る別スレッドのファイル */
    private readonly source: Pick<BackupJob, "file" | "workerFile">,
  ) {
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

  private async runOnce(): Promise<void> {
    if (this.stopping.signal.aborted || !this.due()) return;
    const taking = this.take();
    this.running = taking;
    this.settle(await taking);
  }

  private due(): boolean {
    const { dataDir, databaseId } = this.k.paths;
    const now = this.k.clock.now();
    const last = Math.max(this.damagedAt ?? -Infinity, lastBackupAt(dataDir, databaseId, now) ?? -Infinity);
    return now - last >= TAKE_EVERY_MS;
  }

  private take(): Promise<BackupResult> {
    const { db, clock, paths } = this.k;
    return takeBackup({ ...this.source, db, dataDir: paths.dataDir, databaseId: paths.databaseId, now: clock.now(), signal: this.stopping.signal });
  }

  private settle(result: BackupResult): void {
    // 終わるときに止めた分は、失敗として残さない
    if (this.stopping.signal.aborted) return;
    this.damagedAt = result.kind === "damaged" ? this.k.clock.now() : null;
    if (result.kind === "damaged") this.k.log.error(`DB が壊れています（控えにせず、前の控えを残します）: ${result.detail}`);
    else if (result.kind === "failed") this.k.log.warn(`DB の控えを取れませんでした: ${result.message}`);
  }
}
