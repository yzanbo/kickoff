// 巻き戻しの「ファイルも戻す」の取り決め。ファイルは Kickoff が作業の始めと終わりに取る作業場所の控え（どの AI でも同じ）から戻す。
// 戻すのは巻き戻す範囲の作業のあいだに変わったファイルだけで、そのあとでほかから変わったファイルは選んだものだけ戻す

/** 巻き戻す範囲の作業でファイルに起きた変化（戻すと逆になる: 変えた → 中身を戻す・作った → ゴミ箱へ・消した → 作り直す） */
export const FILE_CHANGES = ["modified", "added", "deleted"] as const;
export type FileChange = (typeof FILE_CHANGES)[number];

/** 戻すとそのファイルに起きること（一覧の行に添える） */
export const FILE_RESTORE_LABELS: Record<FileChange, string> = {
  modified: "中身を戻す",
  added: "ゴミ箱へ",
  deleted: "作り直す",
};

/** 戻すファイルの 1 行 */
export interface RestoreFile {
  /** 絶対パス（ほかから変わったファイルを選ぶときの鍵） */
  path: string;
  /** 作業場所からの相対パス（区切りは「/」） */
  name: string;
  change: FileChange;
}

/**
 * ファイルを戻す前の一覧（dry_run の答え）と、戻した結果（files が戻したもの・changed_elsewhere が戻さなかったもの）。
 * 行の増減は files を戻したときの量（足した行を戻すと消えるので、作業の変更とは逆）
 */
export interface FileRestorePlan {
  /** 戻すファイル（巻き戻す範囲の作業で変わり、そのあとはほかから変わっていない） */
  files: RestoreFile[];
  /** ほかから変わったファイル（作業のあとに利用者・別のチャットが変えた。選んだものだけ戻す） */
  changed_elsewhere: RestoreFile[];
  /** 控えなかったファイル（上限より大きい・読めない）のうち、巻き戻す範囲で変わったもの（絶対パス。戻らない） */
  skipped: string[];
  /** もうない作業場所（そこで変わったファイルは戻せない） */
  missing_workplaces: string[];
  insertions: number;
  deletions: number;
}

/** 控えなかったファイル（大きい・読めない。作業場所からの相対パス）。size と mtime（ミリ秒）は、巻き戻す範囲の中で変わったかを見る目印 */
export interface SkippedFile {
  path: string;
  size: number;
  mtime: number;
}

/** 控えないファイルの上限（バイト。これより大きいファイルは控えず、戻す前の一覧に出す） */
export const SNAPSHOT_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** 戻す前の確かめに添える、控えていないもの */
export const NOT_SNAPSHOTTED_NOTE = "作業場所の外のファイルと、Git で無視するファイル（node_modules・.env など）は控えていないので戻りません。";
