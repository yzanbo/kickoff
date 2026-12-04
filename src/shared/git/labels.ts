// Git の値の一覧と画面の名前（変更の種類・途中で止まる操作）と、コアと画面が同じに使う上限

/**
 * Git の変更のあるファイルの種類（VS Code のソース管理と同じ記号）。
 * M: 変更 / A: 追加 / D: 削除 / R: 名前の変更 / C: コピー / T: 種類の変更 / U: 未追跡（新しいファイル） / !: 競合
 */
export const GIT_CHANGE_KINDS = ["M", "A", "D", "R", "C", "T", "U", "!"] as const;
export type GitChangeKind = (typeof GIT_CHANGE_KINDS)[number];
/** 変更の種類の名前（差分の見出し・一覧の印に出す） */
export const GIT_CHANGE_LABELS: Record<GitChangeKind, string> = {
  M: "変更",
  A: "追加",
  D: "削除",
  R: "名前の変更",
  C: "コピー",
  T: "種類の変更",
  U: "未追跡",
  "!": "競合",
};

/** 途中で止まることのある Git の操作（衝突したときに、取りやめる・続けるを選んでもらう） */
export const GIT_OPERATIONS = ["merge", "rebase", "cherry-pick", "revert"] as const;
export type GitOperation = (typeof GIT_OPERATIONS)[number];
export const GIT_OPERATION_LABELS: Record<GitOperation, string> = {
  merge: "マージ",
  rebase: "リベース",
  "cherry-pick": "チェリーピック",
  revert: "リバート",
};

/** 履歴の「ここへリセット」の仕方（soft: 変更をステージに残す / mixed: 変更を作業場所に残す / hard: 変更を捨てる） */
export const GIT_RESET_MODES = ["soft", "mixed", "hard"] as const;
export type GitResetMode = (typeof GIT_RESET_MODES)[number];
export const GIT_RESET_MODE_LABELS: Record<GitResetMode, string> = {
  soft: "ソフト",
  mixed: "混合",
  hard: "ハード",
};

/**
 * クリップボードに入れるパッチの上限（文字）。コアは 1 つのコミットのパッチで、画面はいくつか選んだコミットのパッチをつなげた全体で見る。
 * 途中で切ったパッチは当てられないので、超えたら切らずに断る
 */
export const MAX_PATCH_CHARS = 5_000_000;
