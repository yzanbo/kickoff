// 画面の書き方の決まり（店・時間で進む表示・ダイアログ・ドラッグの終わり・一覧の操作・並べ替えの保存。structure.config.mjs の patterns に並べる）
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
  // ダイアログの知らせ（閉じた・押した・落とした）は、描いた側の部品と外側のダイアログにも伝わる。要素に直に書くと、中のものを閉じたときに外側まで閉じる・見えない画面に残って画面全体が押せなくなる
  {
    name: "dialog-through-hook",
    files: ["src/features/*/ui/**", "src/foundation/ui/**", "src/app/renderer/**"],
    // 出す関数・React を通さずその場で出す覆い
    allow: ["src/foundation/ui/lib/overlays.ts", "src/foundation/ui/document/holdCover.ts"],
    forbid: [
      { text: ".showModal(" },
      ...["onClose", "onFocus", "onClick", "onDoubleClick", "onContextMenu", "onDragEnter", "onDragOver", "onDragLeave", "onDrop"].map((name) => ({ attr: `dialog.${name}` })),
    ],
    message: "<dialog> は useModalDialog で出し、閉じた知らせは onClose に渡して、返り値の dialogProps を渡す（要素に直に書かない）",
  },
  // つかんだ物が、ドラッグの間に画面から外れる（描き直しで別のまとまりへ移る・消える）と、dragend は外れた物にだけ届き、React の onDragEnd は呼ばれない
  {
    name: "drag-end-from-source",
    files: ["src/features/*/ui/**", "src/foundation/ui/**", "src/app/renderer/**"],
    codeOnly: true,
    // 終わりを受ける関数の置き場（なぜ使わないかの説明に名前を書く）
    allow: ["src/foundation/ui/kit/dragGhost.ts"],
    forbid: [{ text: "onDragEnd" }],
    message: "ドラッグの終わりを onDragEnd で受けない（startDragGhost の done か whenDragEnds で受ける。つかんだ物がドラッグの間に作り直されると、onDragEnd は呼ばれず、動かしている印・覆いが残る）",
  },
  // 一覧の操作はサイドバーとボードで 1 つ（片方だけに書くと、直し忘れと、失敗しても知らせない保存が生まれる）
  {
    name: "list-shared-actions",
    files: ["src/features/{sidebar,board}/ui/**"],
    codeOnly: true,
    // 読むだけ
    allow: ["src/features/board/ui/useFeed.ts"],
    // 失敗の種類を見分ける ApiError と、読み込む場所（@/foundation/ui/api/…）は書いてよい。パスは、囲む引用符・前に付くメソッドによらず見る。確かめずに親から外す detachChildNow も止める
    forbid: [{ text: "Api", except: ["ApiError"] }, { text: "/api/", except: ["/ui/api/"] }, { text: "detachChildNow" }],
    message: "サイドバーとボードから、コアの API を直に呼ばない（グループは createGroup・useGroupActions・useGroupTargets、親から外すのは detachToList・raiseChildren、プロジェクトの並べ替えは useProjectDrag。読むだけなら、理由を書いて allow へ）",
  },
  // 並べ替えの保存は、失敗を知らせ、保存できてから画面の設定を変える関数だけが呼ぶ
  {
    name: "reorder-through-save",
    files: ["renderer"],
    codeOnly: true,
    // 保存する関数の置き場 3 つと、コアの API の宣言 3 つ
    allow: [
      ...["projects/ui/projectOrder.ts", "chatList/ui/chatOrder.ts", "groups/ui/saveGroupOrder.ts"],
      ...["projects/ui/api/projects.ts", "chat/ui/api/chats.ts", "groups/ui/api/groups.ts"],
    ].map((f) => `src/features/${f}`),
    // 名前だけでなくパスも見る（名前を変えても、API を通さずに書いても当たる）
    forbid: ["reorderProjects", "reorderChats", "reorderGroups", "/api/projects/order", "/chats/order", "/groups/order", "/api/project-groups/order"].map((text) => ({ text })),
    message: "並べ替えの保存は saveProjectOrder・saveProjectGroupOrder・saveChatOrder・saveGroupOrder を通す（失敗は知らせ、画面の設定は保存できてから変える）",
  },
];
