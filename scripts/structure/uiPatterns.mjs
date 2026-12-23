// 画面の店・時間で進む表示の書き方の決まり（structure.config.mjs の patterns に並べる）
/** @type {import("../structure.config.mjs").PatternRule[]} */
export const UI_PATTERNS = [
  // 画面の店は店の家族（createCell・createSignal・createRegistry・createStore）で書く。知らせの受け手の Set を手で持たない
  {
    name: "ui-store-family",
    files: ["renderer"],
    allow: [
      "src/foundation/ui/store/**",
      // まだ乗せ替えていない機能の手書きの店（乗せ替えたら、ここから外す）
      ...["panel/ui/state/panelStore.ts", "projects/ui/toolPanel/useToolPanelWorktree.ts"].map((f) => `src/features/${f}`),
    ],
    forbid: [{ new: "Set", typeArgs: "() => void" }],
    message: "知らせの受け手の Set を手で持たない（@/foundation/ui/store の createCell・createSignal・createRegistry か、店 createStore を使う）",
  },
  // 描く中で Date.now() を読むと、React Compiler が時刻を入力と見なさず、描き直しても初めの結果を使い回す（経過・残りの表示が止まる）
  {
    name: "ui-now",
    files: ["src/features/*/ui/**/*.tsx", "src/foundation/ui/**/*.tsx", "src/app/renderer/**/*.tsx"],
    // 描く中ではなく、押したとき・effect・初めの値だけで読む
    allow: ["childChats/ui/ChildCreatedNotice.tsx", "docker/ui/DockerTab.tsx", "git/ui/ChangesPopoutPage.tsx", "github/ui/GitHubPullChanges.tsx"].map((f) => `src/features/${f}`),
    forbid: [{ member: "Date.now" }],
    message: "部品の中で Date.now() を直に読まない（時間で進む表示は useNow の戻り値で計算する。押したとき・effect だけで読むなら ui-now の allow へ）",
  },
  // 戻り値を捨てると、描き直しても時刻を渡さない所が進まない（文の頭の呼び出しを、字下げの空白 2 つで見る）
  {
    name: "ui-now-used",
    files: ["renderer"],
    forbid: [{ text: "  useNow(" }],
    message: "useNow の戻り値を捨てない（const now = useNow(…) で受けて時刻の計算に渡す。時刻を描くのが子なら、子で呼ぶ）",
  },
];
