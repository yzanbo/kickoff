// 控えの様子の覚え。壊れているのを見つけた時刻と、知らせを閉じた時刻は、起動し直しても続くよう DB（meta）にも書く
import type { DatabaseSync } from "node:sqlite";
import { readMeta, writeMeta } from "@/foundation/core/db/meta";
import { HEALTHY, type BackupHealth } from "./health";

const DAMAGED_AT = "db_damaged_at";
const DISMISSED_AT = "db_backup_dismissed_at";

export class HealthStore {
  private current: BackupHealth;

  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number,
    private readonly onWriteError: (e: unknown) => void,
  ) {
    this.current = { ...HEALTHY, damagedAt: this.read(DAMAGED_AT), dismissedAt: this.read(DISMISSED_AT) };
  }

  get(): BackupHealth {
    return this.current;
  }

  set(change: Partial<BackupHealth>): void {
    this.current = { ...this.current, ...change };
    // 壊れた DB には書けないことがある。そのときはメモリだけに持つ（次の起動で調べ直して、また見つける）
    try {
      this.write(DAMAGED_AT, this.current.damagedAt);
      this.write(DISMISSED_AT, this.current.dismissedAt);
    } catch (e) {
      this.onWriteError(e);
    }
  }

  /** いまより先の時刻（時計が狂っていたときの覚え）は、いまとして読む（いつまでも調べない・知らせないことがないように） */
  private read(key: string): number | null {
    const at = Date.parse(readMeta(this.db, key) ?? "");
    return Number.isNaN(at) ? null : Math.min(at, this.now());
  }

  private write(key: string, at: number | null): void {
    writeMeta(this.db, key, at === null ? null : new Date(at).toISOString());
  }
}
