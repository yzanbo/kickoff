// DB の控えの知らせ（コアが控えを取るたびに調べた結果と、控えに戻したあとの知らせ）

/** DB を入れ替えたあとの知らせ（閉じるまで残す） */
export interface ReplacedNotice {
  kind: "replaced";
  /** 戻した控えを取った時刻（ISO。新しく始めたなら null） */
  backup_at: string | null;
  /** 別の名前・別の場所に残したもの（path = 開いて見せる場所。なければ null） */
  leftovers: { text: string; path: string | null }[];
}

/** 画面に出す知らせ。damaged = DB の一部が壊れている / overdue = 控えを何日も取れていない / replaced = 控えに戻した・新しく始めた */
export type DbBackupNotice =
  | ReplacedNotice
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
