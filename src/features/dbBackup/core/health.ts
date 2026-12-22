// 控えの様子から、画面に何を知らせるかを決める（純粋な計算。時刻はどれも ms）
import type { DbBackupNotice } from "@shared/dbBackup/types";

const DAY = 24 * 60 * 60 * 1000;
/** 控えを取れない日がこれだけ続いたら知らせる */
const OVERDUE_MS = 3 * DAY;
/** 閉じた知らせを、直っていなければまた出すまで */
const QUIET_MS = DAY;

export interface BackupHealth {
  /** 壊れているのを最後に見つけた時刻 */
  damagedAt: number | null;
  /** 知らせを閉じた時刻 */
  dismissedAt: number | null;
  /** 最後に試して取れなかったわけ（取れた・まだ試していないなら null） */
  failure: string | null;
}

export const HEALTHY: BackupHealth = { damagedAt: null, dismissedAt: null, failure: null };

export interface BackupTimes {
  now: number;
  /** いちばん新しい控え */
  last: number | null;
  /** 控えを取り始めた時刻（控えがまだ 1 つもないとき、取れない日をここから数える） */
  since: number | null;
}

/** いま壊れているか。見つけたあとに控えが取れていれば、もう壊れていない（控えに戻した DB に残っている、前の覚えもこれで外れる） */
export const isDamaged = ({ damagedAt }: BackupHealth, last: number | null): boolean => damagedAt !== null && damagedAt > (last ?? -Infinity);

/** 画面に出す知らせ（なければ null） */
export function noticeOf(health: BackupHealth, { now, last, since }: BackupTimes): DbBackupNotice | null {
  if (health.dismissedAt !== null && now - health.dismissedAt < QUIET_MS) return null;
  const last_backup_at = last === null ? null : new Date(last).toISOString();
  if (isDamaged(health, last)) return { kind: "damaged", last_backup_at };
  const from = last ?? since;
  if (health.failure === null || from === null || now - from < OVERDUE_MS) return null;
  return { kind: "overdue", last_backup_at, days: Math.floor((now - from) / DAY), reason: health.failure };
}
