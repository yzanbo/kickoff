// DB の控えの知らせ（コアが控えを取るたびに調べた結果）

/** 画面に出す知らせ。damaged = DB の一部が壊れている / overdue = 控えを何日も取れていない */
export type DbBackupNotice =
  | {
      kind: "damaged";
      /** いちばん新しい控えの時刻（ISO。控えが 1 つもなければ null） */
      last_backup_at: string | null;
    }
  | {
      kind: "overdue";
      last_backup_at: string | null;
      /** 取れていない日数 */
      days: number;
      /** 最後に取れなかったわけ */
      reason: string;
    };

export interface DbBackupStatus {
  /** 知らせることがなければ null */
  notice: DbBackupNotice | null;
}
