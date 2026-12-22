// DB の控えの知らせの文（純粋な計算）
import type { DbBackupNotice } from "@shared/dbBackup/types";
import { formatDayTime } from "@/foundation/ui/lib/time";

export interface DbBackupNoticeText {
  title: string;
  detail: string;
  /** 閉じるボタンの文 */
  dismiss: string;
}

export function noticeTextOf(notice: DbBackupNotice, now = new Date()): DbBackupNoticeText {
  const last = notice.last_backup_at === null ? null : formatDayTime(notice.last_backup_at, now);
  if (notice.kind === "damaged") {
    return {
      title: "Kickoff のデータベースの一部が壊れています",
      detail: last === null ? "控えはまだありません。" : `いちばん新しい控えは ${last} のものです。直るまで、新しい控えは取りません。`,
      dismiss: "このまま使う",
    };
  }
  return {
    title: `データベースの控えを ${notice.days} 日取れていません`,
    detail: `${notice.reason}。${last === null ? "控えはまだありません。" : `いちばん新しい控えは ${last} のものです。`}`,
    dismiss: "閉じる",
  };
}
