// DB の控えの知らせの文（純粋な計算）
import type { DbBackupNotice } from "@shared/dbBackup/types";
import { formatDayTime } from "@/foundation/ui/lib/time";

export interface DbBackupNoticeText {
  title: string;
  /** 見出しの下の行（path があれば［場所を開く］を添える） */
  lines: { text: string; path: string | null }[];
  /** 控えに戻すボタンの文（戻すことを勧めない・戻す控えがないときは null） */
  restore: string | null;
  /** 閉じるボタンの文 */
  dismiss: string;
}

const line = (text: string) => ({ text, path: null });

/** 控えに戻すと、控えのあとに行ったことが元に戻る（消したものがまた出る・外したものが戻る） */
const AFTER_RESTORE = [
  "そのあとの会話や変更はなくなりました。",
  "控えのあとに消したチャットが、また出ていることがあります。その添付や、AI の会話の続きは戻りません。",
  "控えのあとにゴミ箱から戻したものは、またゴミ箱に入っています。",
  "連携を外したスマホが、また連携していることがあります。設定で確かめてください。",
];

export function noticeTextOf(notice: DbBackupNotice, now = new Date()): DbBackupNoticeText {
  if (notice.kind === "replaced") {
    const { backup_at, leftovers } = notice;
    return {
      title: backup_at === null ? "新しいデータベースで始めました" : `${formatDayTime(backup_at, now)} の控えに戻しました`,
      lines: [...(backup_at === null ? [] : AFTER_RESTORE.map(line)), ...leftovers],
      restore: null,
      dismiss: "閉じる",
    };
  }
  const last = notice.last_backup_at === null ? null : formatDayTime(notice.last_backup_at, now);
  if (notice.kind === "damaged") {
    const day = notice.last_backup_at === null ? null : new Date(notice.last_backup_at);
    return {
      title: "Kickoff のデータベースの一部が壊れています",
      lines: [line(last === null ? "控えはまだありません。" : `いちばん新しい控えは ${last} のものです。直るまで、新しい控えは取りません。`)],
      restore: day && `${day.getMonth() + 1}/${day.getDate()} の控えに戻す`,
      dismiss: "このまま使う",
    };
  }
  return {
    title: `データベースの控えを ${notice.days} 日取れていません`,
    lines: [line(`${notice.reason}。${last === null ? "控えはまだありません。" : `いちばん新しい控えは ${last} のものです。`}`)],
    restore: null,
    dismiss: "閉じる",
  };
}
