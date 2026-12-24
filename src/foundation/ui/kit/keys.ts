// 土台の部品（メニュー・ポップオーバー・ダイアログ・候補の一覧・パレットの絞り込み・木・一覧の物・複数選択・欄・検索の欄・タブ・画像・文書・外のリンク・エディタ）の、その場所だけで効くキーの宣言。
// 殻（app/renderer/commands.ts）が keyItems で一覧に入れ、部品は matchKeyOf（判定）・useCommandKeys（表示）で同じ宣言を読む。
// id は利用者が変えたキーを覚える鍵になるので、あとで変えない。機能の部品が同じ動作を持つときも、ここの宣言を読む（一覧の物の名前を変える・文書の保存など）。
// 文書の保存もここに置く: kit/codemirror が読むが、document/ は kit を読む（kit/ask）ので、document/ に置くと兄弟のフォルダが循環する
import { fixedKey, localKey } from "@/foundation/ui/commands";

/** メニュー（右クリック・「…」で開く PopupMenu と、項目の横に開く子のメニュー） */
export const menuKeys = {
  /** 開いたメニューで（ピントがメニューの外でも）。端では回り込む（まだ選んでいなければ先頭から） */
  next: localKey({ id: "menu.next", title: "次の項目へ", keys: "ArrowDown", where: "メニュー" }),
  /** 開いたメニューで（ピントがメニューの外でも）。端では回り込む（まだ選んでいなければ最後から） */
  previous: localKey({ id: "menu.previous", title: "前の項目へ", keys: "ArrowUp", where: "メニュー" }),
  /** 子のメニューを開く項目で（メニューは閉じない） */
  openSubmenu: localKey({ id: "menu.openSubmenu", title: "子のメニューを開く", keys: "ArrowRight", where: "メニュー" }),
  /** 子のメニューの項目で（開いた項目にピントを戻す。入力欄の中では文字の間を動く） */
  closeSubmenu: localKey({ id: "menu.closeSubmenu", title: "子のメニューを閉じる", keys: "ArrowLeft", where: "メニュー" }),
  /** 開いたメニューで（重なったいちばん上のメニューだけを閉じ、ポップオーバー・パネル・ダイアログを閉じるキーには渡さない） */
  close: localKey({ id: "menu.close", title: "メニューを閉じる", keys: "Escape", where: "メニュー", required: true }),
};

/** ポップオーバー（押すと開く一覧・詳細。Popover） */
export const popoverKeys = {
  /** 開いたポップオーバーで（重なったいちばん上だけを閉じ、パネル・ダイアログを閉じるキーと、選んだものを外すキーには渡さない） */
  close: localKey({ id: "popover.close", title: "ポップオーバーを閉じる", keys: "Escape", where: "ポップオーバー", required: true }),
};

/** ダイアログ（Dialog・聞くダイアログ ask・パレット・画像を大きく見るダイアログ） */
export const dialogKeys = {
  /** ダイアログ・パレット（<dialog>）で。閉じるのはブラウザ（Kickoff は判定しない） */
  close: fixedKey({ id: "dialog.close", title: "ダイアログを閉じる", keys: "Escape", where: "ダイアログ" }),
  /** 聞くダイアログの複数行の入力欄で（⇧Enter は改行。1 行の入力欄・ボタンでは、ブラウザのフォームの動きで Enter が決める） */
  confirm: localKey({ id: "dialog.confirm", title: "決める", keys: ["Enter", "mod+Enter"], where: "聞くダイアログの欄", required: true }),
  /** 入力のダイアログの、文から案を作ってもらう欄で（作っている間は効かない） */
  suggest: localKey({ id: "dialog.suggest", title: "入力の案を作る", keys: "mod+Enter", where: "案を作る欄" }),
};

/** 候補の一覧（パレット・候補を出す入力欄。入力欄にピントを置いたまま候補を選ぶ useRovingList の activeDescendant） */
export const pickerKeys = {
  /** 端では回り込む（まだ選んでいなければ先頭へ） */
  next: localKey({ id: "picker.next", title: "次の候補へ", keys: "ArrowDown", where: "候補の一覧" }),
  /** 端では回り込む（まだ選んでいなければ最後へ） */
  previous: localKey({ id: "picker.previous", title: "前の候補へ", keys: "ArrowUp", where: "候補の一覧" }),
  pick: localKey({ id: "picker.pick", title: "選んでいる候補に決める", keys: "Enter", where: "候補の一覧", required: true }),
};

/** パレット（PaletteDialog）の入力欄で、絞り込みの行（全文検索の探す範囲・⌘⇧A の一覧のプロジェクト）を順に切り替える。端では反対の端へ */
export const paletteFilterKeys = {
  next: localKey({ id: "paletteFilter.next", title: "次の絞り込みへ", keys: "Tab", where: "探すダイアログ" }),
  previous: localKey({ id: "paletteFilter.previous", title: "前の絞り込みへ", keys: "shift+Tab", where: "探すダイアログ" }),
};

/** 木（ファイル・ノート・DB の木。木そのものにピントがあるとき。行の中の名前の欄・ボタンのキーはその部品のもの。開く・名前を変えるは itemKeys） */
export const treeKeys = {
  /** 端では回り込む */
  next: localKey({ id: "tree.next", title: "次の行へ", keys: "ArrowDown", where: "ファイルなどの木", typing: false }),
  /** 端では回り込む */
  previous: localKey({ id: "tree.previous", title: "前の行へ", keys: "ArrowUp", where: "ファイルなどの木", typing: false }),
  first: localKey({ id: "tree.first", title: "先頭の行へ", keys: "Home", where: "ファイルなどの木", typing: false }),
  last: localKey({ id: "tree.last", title: "最後の行へ", keys: "End", where: "ファイルなどの木", typing: false }),
  /** 閉じたフォルダは開き、開いていれば最初の子の行へ */
  expand: localKey({ id: "tree.expand", title: "開く・子の行へ", keys: "ArrowRight", where: "ファイルなどの木", typing: false }),
  /** 開いたフォルダは閉じ、閉じていれば親の行へ */
  collapse: localKey({ id: "tree.collapse", title: "閉じる・親の行へ", keys: "ArrowLeft", where: "ファイルなどの木", typing: false }),
};

/** 一覧の物（木の行・チャットの行・カード・タブ）にピントがあるとき。Finder と同じく、Enter は名前の変更で、開くのは押す・Space */
export const itemKeys = {
  /** 名前を変えられない物（DB の木など）では開く（開くキーと合わせた判定は kit/list/itemKeyActions の opensItem） */
  rename: localKey({ id: "item.rename", title: "名前を変える", keys: "Enter", where: "一覧の行", typing: false }),
  open: localKey({ id: "item.open", title: "開く", keys: " ", where: "一覧の行", typing: false }),
};

/** 一覧の複数選択（useMultiSelect。サイドバー・ボード・送信待ち・ファイル・変更・ノートの欄・履歴のコミット）。クリックと一緒の操作で、見るだけ */
export const selectKeys = {
  /** 押したものを選んだものに足す・外し、範囲の起点にする */
  toggle: fixedKey({ id: "select.toggleByClick", title: "1 つずつ選ぶ・外す", keys: "mod+click", where: "一覧の行" }),
  /** 起点から押したものまでを、選んだものに足す */
  range: fixedKey({ id: "select.rangeByClick", title: "範囲で選ぶ", keys: "shift+click", where: "一覧の行" }),
};

/** 名前を変えている欄・決める欄（InlineName・CommitInput）と、一覧を絞り込む検索欄（SearchField） */
export const fieldKeys = {
  /** 名前を変えている欄・1 行の決める欄で（ピントを外しても決める） */
  commit: localKey({ id: "field.commit", title: "決める", keys: ["Enter", "mod+Enter"], where: "名前の欄", required: true }),
  /** 複数行の決める欄で（Enter は改行。ピントを外しても決める） */
  commitMultiline: localKey({ id: "field.commitMultiline", title: "複数行の欄で決める", keys: "mod+Enter", where: "複数行の決める欄", required: true }),
  /** 名前を変えている欄で（ポップオーバー・パネル・ダイアログを閉じるキーには渡さない） */
  cancel: localKey({ id: "field.cancel", title: "やめる（元に戻す）", keys: "Escape", where: "名前の欄", required: true }),
  /** 絞り込みの検索欄で、検索語があるとき（なければポップオーバー・パネル・ダイアログを閉じるキーに渡す） */
  clearSearch: localKey({ id: "field.clearSearch", title: "検索語を消す", keys: "Escape", where: "絞り込みの欄" }),
};

/** 検索の欄（FindField。ページ・チャット・ノートと SQL のエディタの検索で同じ）。探し方の 3 つは files の「検索」の画面の欄でも効く */
export const findKeys = {
  next: localKey({ id: "find.next", title: "次の一致へ", keys: ["Enter", "ArrowDown"], where: "検索の欄" }),
  previous: localKey({ id: "find.previous", title: "前の一致へ", keys: ["shift+Enter", "ArrowUp"], where: "検索の欄" }),
  /** 置き換えの欄でも効く（呼ぶ側が Esc の動きを決めていれば、その動き） */
  close: localKey({ id: "find.close", title: "検索を閉じる", keys: "Escape", where: "検索の欄", required: true }),
  /** 置き換えの欄で（エディタの検索の欄） */
  replace: localKey({ id: "find.replace", title: "1 つ置き換える", keys: "Enter", where: "置き換えの欄" }),
  /** 置き換えの欄で（エディタの検索の欄） */
  replaceAll: localKey({ id: "find.replaceAll", title: "すべて置き換える", keys: "mod+Enter", where: "置き換えの欄" }),
  /** 探し方の切り替え（VS Code と同じ。⌥ を押すと文字が変わるので、キーの位置で見る）。名前は FindOptionName と同じ */
  caseSensitive: localKey({ id: "find.caseSensitive", title: "大文字と小文字の区別を切り替える", keys: "alt+mod+code:KeyC", where: "検索の欄" }),
  wholeWord: localKey({ id: "find.wholeWord", title: "単語単位で探すかを切り替える", keys: "alt+mod+code:KeyW", where: "検索の欄" }),
  regex: localKey({ id: "find.regex", title: "正規表現で探すかを切り替える", keys: "alt+mod+code:KeyR", where: "検索の欄" }),
};

/** 横に並ぶタブの列（useTabs）・切り替えボタンの組（Segmented）・ピルの行（PillGroup）。端では回り込み、タブと切り替えボタンは移った先を選ぶ */
export const tabsKeys = {
  next: localKey({ id: "tabs.next", title: "次のタブ・ボタンへ", keys: "ArrowRight", where: "タブの列", typing: false }),
  previous: localKey({ id: "tabs.previous", title: "前のタブ・ボタンへ", keys: "ArrowLeft", where: "タブの列", typing: false }),
};

/** 縦に並ぶタブの列（設定・プロジェクトの編集のダイアログの左の項目）。端では回り込み、移った先を選ぶ */
export const verticalTabsKeys = {
  next: localKey({ id: "verticalTabs.next", title: "次のタブへ", keys: "ArrowDown", where: "縦のタブの列", typing: false }),
  previous: localKey({ id: "verticalTabs.previous", title: "前のタブへ", keys: "ArrowUp", where: "縦のタブの列", typing: false }),
};

/** 画像を大きく見ているとき（ImageViewer） */
export const imageKeys = {
  /** 何枚もあるとき */
  previous: localKey({ id: "image.previous", title: "前の画像", keys: "ArrowLeft", where: "画像の表示", typing: false }),
  /** 何枚もあるとき */
  next: localKey({ id: "image.next", title: "次の画像", keys: "ArrowRight", where: "画像の表示", typing: false }),
  /** ⌘+（US 配列は ⌘⇧=、JIS 配列は ⌘⇧;。記号は ⇧ を問わない）と、⇧ なしで押せる ⌘=・⌘;（JIS で + のキー） */
  zoomIn: localKey({ id: "image.zoomIn", title: "拡大", keys: ["mod++", "mod+=", "mod+;"], where: "画像の表示", typing: false }),
  zoomOut: localKey({ id: "image.zoomOut", title: "縮小", keys: "mod+-", where: "画像の表示", typing: false }),
  fit: localKey({ id: "image.fit", title: "画面に合わせる", keys: "mod+0", where: "画像の表示", typing: false }),
  /** 指した位置を中心に（トラックパッドのピンチも同じ。useImageZoom）。クリックと一緒の操作で、見るだけ */
  zoomByWheel: fixedKey({ id: "image.zoomByWheel", title: "拡大・縮小", keys: "ctrl+wheel", where: "画像の表示" }),
};

/** 外のリンク（本文の外のリンク・「GitHub で開く」。external の openLink）。クリックと一緒の操作で、見るだけ */
export const linkKeys = {
  /** リンクを開く先の設定（Kickoff のブラウザ / 既定のブラウザ）の反対で開く */
  swapTarget: fixedKey({ id: "link.swapTargetByClick", title: "開き先を入れ替えて開く", keys: "mod+click", where: "外のリンク" }),
};

/**
 * 保存のキーが効く場所: ノート（本文・表のセル・題名・Excel の表）・ファイルのエディタ・DB のテーブルのデータ（結果の表・絞り込みの欄・セルの書き直し）。
 * そこで効くほかの項目と同じ名前で並べる（同じ名前の場所どうしでぶつかりを見るため。CSV の表・HTML のページはほかのキーがないので並べない）
 */
const SAVE_PLACES = ["ノートの本文", "ノートの表のセル", "ノートの題名", "Excel の表", "Excel のセルの書き換え", "ファイルのエディタ", "結果の表", "テーブルの絞り込みの欄", "セルの書き直し"];

/** 文書（ノート・ファイル） */
export const documentKeys = {
  /** 開いている文書のエディタ・DB のテーブルのデータで（CodeMirror は baseExtensions の onSave。すべて保存は殻の document.saveAll） */
  save: localKey({ id: "document.save", title: "保存", keys: "mod+s", where: SAVE_PLACES, whereLabel: "ノート・ファイル・表" }),
};

/** エディタ（ファイルの Monaco・ノートと SQL の CodeMirror）が決めていて、どこでも効くキーと重なるキー。ほかのエディタの既定のキーには、どこでも効くキーが先に動く（commands の keyPlaces.ts） */
const EDITORS = ["ファイルのエディタ", "ノートの本文", "SQL の入力欄"];
export const editorKeys = {
  // 毎日使う編集のキーなので、エディタが使わなかったとき（字下げのない行・1 行目・コメントの書き方のない文書）も、どこでも効くキーを動かさない
  outdent: fixedKey({ id: "editor.outdent", title: "字下げを戻す", keys: "mod+[", where: EDITORS, shadowsEverywhere: true }),
  indent: fixedKey({ id: "editor.indent", title: "字下げする", keys: "mod+]", where: EDITORS, shadowsEverywhere: true }),
  addCursorAbove: fixedKey({ id: "editor.addCursorAbove", title: "上の行にカーソルを足す", keys: "alt+mod+ArrowUp", where: EDITORS, shadowsEverywhere: true }),
  addCursorBelow: fixedKey({ id: "editor.addCursorBelow", title: "下の行にカーソルを足す", keys: "alt+mod+ArrowDown", where: EDITORS, shadowsEverywhere: true }),
  toggleComment: fixedKey({ id: "editor.toggleComment", title: "コメントにする・戻す", keys: "mod+/", where: EDITORS, shadowsEverywhere: true }),
  /** ノートの本文・SQL の入力欄の検索の欄を開く（ファイルのエディタは変えられる files.find） */
  find: fixedKey({ id: "editor.find", title: "エディタの中を検索", keys: "mod+f", where: ["ノートの本文", "SQL の入力欄"] }),
};
