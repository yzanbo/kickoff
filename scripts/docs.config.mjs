// 文書の検査（scripts/check-docs.mjs）の決まり。上限は文書の役目ごとに決める
// （ルートの AGENTS.md 8KB・土台 6KB・機能 4KB と祖先と合わせて 20KB・docs/architecture.md 42KB・docs/features.md（目次と前提）4KB と頭ごとのファイル 24KB・docs/tasks.md・docs/task-asking.md・docs/task-screen.md・docs/task-waits.md・docs/task-progress.md・docs/worktrees.md・docs/worktree-base.md・docs/worktree-carry.md・docs/push.md・docs/chat-lists.md・docs/move-reservation*.md 16KB・docs/dev-guide.md 16KB・docs/work-rules.md 10KB・docs/effects.md 4KB・README 10KB）。上限に届いたら上げずに分ける（細かい決まりは docs/ の文書へ、受け入れは頭ごとのファイルへ）
// 違反は 1 つも残さない（緩める差し替え・基準線は持たない）

import structure, { FEATURES } from "./structure.config.mjs";

export default {
  /** 見る文書（git ls-files に当てる glob） */
  files: ["AGENTS.md", "**/AGENTS.md", "docs/**/*.md", "README.md", "mobile/README.md"],
  /** ファイルごとの上限（バイト）。上から最初に合ったものを当てる */
  limits: [
    { glob: "AGENTS.md", bytes: 8192 },
    { glob: "docs/architecture.md", bytes: 43008 },
    { glob: "docs/tasks.md", bytes: 16384 },
    { glob: "docs/task-asking.md", bytes: 16384 },
    { glob: "docs/task-screen.md", bytes: 16384 },
    { glob: "docs/task-waits.md", bytes: 16384 },
    { glob: "docs/task-progress.md", bytes: 16384 },
    { glob: "docs/worktrees.md", bytes: 16384 },
    { glob: "docs/worktree-base.md", bytes: 16384 },
    { glob: "docs/worktree-carry.md", bytes: 16384 },
    { glob: "docs/push.md", bytes: 16384 },
    { glob: "docs/features.md", bytes: 4096 },
    { glob: "docs/features/*.md", bytes: 24576 },
    { glob: "docs/dev-guide.md", bytes: 16384 },
    { glob: "docs/work-rules.md", bytes: 10240 },
    { glob: "docs/effects.md", bytes: 4096 },
    { glob: "docs/chat-lists.md", bytes: 16384 },
    { glob: "docs/move-reservation*.md", bytes: 16384 },
    { glob: "README.md", bytes: 10240 },
    { glob: "mobile/README.md", bytes: 10240 },
    { glob: "src/foundation/*/AGENTS.md", bytes: 6144 },
    { glob: "**/AGENTS.md", bytes: 4096 },
  ],
  /** AGENTS.md ごとの、自分と祖先のフォルダの AGENTS.md の合計（自動で読み込まれる量）の上限 */
  ancestorsLimit: 20480,
  /** 1 行の上限（バイト。表の行・コードの囲みの中は数えない） */
  lineLimit: 600,
  /** 文書に書かない言葉（HTML のコメントの中・「docs-ignore: 理由」の行と次の行は見逃す）。「名前は」「手前は」などを経緯にしない */
  forbidden: [
    { pattern: "(?<![名手直午])前は", label: "経緯（前は）" },
    { pattern: "以前は", label: "経緯（以前は）" },
    { pattern: "利用者の依頼", label: "依頼の言葉" },
    { pattern: "\\b20\\d\\d-\\d\\d-\\d\\d\\b", label: "日付" },
    { pattern: "メモの(仕様書|方針)", label: "外の文書の番号" },
    { pattern: "札", label: "分からない言葉（押せる小さなラベルはチップ、見るだけの表示はバッジ）" },
    { pattern: "窓", label: "分からない言葉（ウィンドウ・ダイアログ・ポップオーバー・仮想スクロール・コンテキストウィンドウのどれかに言い換える）" },
    { pattern: "(?<!入)口", label: "分からない言葉（API・〇〇する関数・ルート・受け手・登録先のどれかに言い換える。「入口」は残す）" },
    { pattern: "帯", label: "分からない言葉（形しか表さない。読んでいる指示・定型文の列・ステータスバー・系譜の行・〇〇の知らせ・〇〇の範囲など、何をするものかで呼ぶ）" },
  ],
  /**
   * コードのコメントに書かない言葉（「comment-rules-ignore: 理由」の行は見逃す）。コメントは「なぜこの形か」と型で表せない約束を書く。
   * 「前は」は文の頭（行の頭・空白・括弧・句読点のあと）だけを経緯とみなす（「送る前は」「それより前は」は時の条件。comment-rules-ignore: 決まりの言葉を例に書く）。
   * 日付は「〜に直した」の形だけ（書式の例の日付は書いてよい）
   */
  commentForbidden: [
    { pattern: "メモの(仕様書|方針)", label: "外の文書の番号" },
    { pattern: "(?<![^\\s（(、。「])前は|以前は", label: "経緯" },
    { pattern: "\\b20\\d\\d-\\d\\d-\\d\\d ?に", label: "経緯（日付）" },
    { pattern: "利用者の(依頼|指摘)", label: "依頼の言葉" },
    { pattern: "案 ?\\d+|分冊 ?\\d|\\bQ\\d+\\b|開発履歴/|(?:タスク|_tasks)/\\d", label: "外の文書の番号" },
    { pattern: "eslint-disable", label: "使っていない道具の指示" },
  ],
  /** コメントを見るファイル（テストとテストの補助は除く） */
  commentFiles: ["src/**/*.{ts,tsx}", "mobile/src/**/*.{ts,tsx}", "scripts/**/*.mjs", "*.{ts,mjs}"],
  commentExclude: ["**/*.test.{ts,tsx,mjs}", "**/*.dbtest.ts", "**/testing/**"],
  /** 参照の `@shared/…` などを解く別名（import と同じもの） */
  aliases: structure.aliases,
  /** 置かないファイル（中間の層の AGENTS.md は毎回読み込まれる。CLAUDE.md 系は 1 つでもあると Claude Code が AGENTS.md を読まなくなる） */
  forbiddenFiles: [
    "src/features/AGENTS.md",
    "src/foundation/AGENTS.md",
    "src/shared/AGENTS.md",
    "**/CLAUDE.md",
    "**/.claude/CLAUDE.md",
    "**/CLAUDE.local.md",
  ],
  /** 受け入れの一覧の頭ごとのファイル（ID の形・重なり・ファイルの頭・確かめ方の形を見る。目次と前提は docs/features.md） */
  features: ["docs/features/*.md"],
  /** 設計書の機能の表（見出しの下の表の column 列目）の並びが、構造の検査の機能の並びと同じか */
  featureOrder: { file: "docs/architecture.md", heading: "機能の一覧", column: 2, names: FEATURES },
  /** 語彙の表（見出しの下の表の column 列目に ` で囲んで書いた名前が、search のコードにあるか） */
  vocabulary: [
    { file: "docs/architecture.md", heading: "語彙", column: 2, search: ["src", "mobile/src"] },
    { file: "docs/tasks.md", heading: "語彙", column: 2, search: ["src", "mobile/src"] },
    { file: "docs/worktrees.md", heading: "語彙", column: 2, search: ["src", "mobile/src"] },
    { file: "docs/chat-lists.md", heading: "変えたいことと触る所", column: 2, search: ["src", "mobile/src"] },
    { file: "docs/chat-lists.md", heading: "変えたいことと触る所", column: 3, search: ["src", "mobile/src"] },
  ],
};
