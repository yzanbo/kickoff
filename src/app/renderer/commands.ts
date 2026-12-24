// アプリの殻が持つコマンド（機能に属さないもの）: ⌘F ページの中を探す・⇧⌘S すべて保存・⌘[ ⌘] 前の画面・次の画面・
// ⌘R いま見ているものを取り直す・⌥⌘I 開発者ツール（この 2 つはアプリのメニューの「表示」にも置く）。
// 土台の部品（メニュー・木・検索の欄など）が自分で判定する、その場所だけで効くキーの宣言と、アプリのメニュー・Mac のキー（見るだけ）も、
// 土台は contributes.ts を持てないのでここで一覧に入れる
import { SaveAll } from "lucide-react";
import { DEVTOOLS_MENU_ID } from "@shared/foundation/ipc";
import { commandHandler, commands, devtoolsOfFocused, keyItems, REFRESH_COMMAND_ID, refreshFocused, type CommandContext } from "@/foundation/ui/commands";
import { saveAll } from "@/foundation/ui/document/leaveLocal";
import { dialogKeys, documentKeys, editorKeys, fieldKeys, findKeys, imageKeys, itemKeys, linkKeys, menuKeys, paletteFilterKeys, pickerKeys, popoverKeys, selectKeys, tabsKeys, treeKeys, verticalTabsKeys } from "@/foundation/ui/kit/keys";
import { runPageFind } from "@/foundation/ui/kit/pageFind";
import { pressFocusedRefresh } from "@/foundation/ui/kit/refreshKey";
import { showToast } from "@/foundation/ui/kit/toast";
import { inPopover } from "@/foundation/ui/lib/overlays";
import { appMenuItems } from "@/foundation/ui/shell/appMenu";
import { appMenuKeys, macKeys } from "@/foundation/ui/shell/appMenuKeys";

/** ⌘[ / ⌘] が呼ぶ、いまの履歴の 1 歩（App が useNavigationHistory の step を置く。動けなければ false） */
export const historySteps = commandHandler<[step: -1 | 1]>();

/** ⌘[ ⌘] は、開いているダイアログ・ポップオーバーの後ろの画面を替えない（エディタの中は字下げのキー。kit/keys の editorKeys） */
const outsidePopover = ({ event }: CommandContext): boolean => !inPopover(event?.target);

export const appCommands = [
  commands.item({
    id: "page.find",
    title: "ページの中を探す",
    keys: "mod+f",
    windows: "both",
    // 開いているページ（ファイル・検索・変更の右側・履歴の詳細・ノート・別ウィンドウ）が置いた検索を開き（kit/pageFind）、なければボードのチャット名の検索欄へ（別ウィンドウはキーを奪わない）。
    // チャットの中・チャットの画面の右の欄の検索は捕捉で先に受け取り、エディタ（Monaco・CodeMirror）の中ならエディタが自分の検索を開く
    run: ({ window }) => {
      if (runPageFind()) return;
      if (window === "popout") return false;
      const boardSearch = document.querySelector<HTMLInputElement>("main .board-search input");
      boardSearch?.focus();
      boardSearch?.select();
    },
  }),
  // このウィンドウで開いている、まだ保存していないノート・ファイルをまとめて保存する
  commands.item({
    id: "document.saveAll",
    title: "すべて保存",
    group: "操作",
    icon: SaveAll,
    keywords: "すべてほぞん subetehozon すべて subete ぜんぶ zenbu ほぞん hozon save all",
    keys: "mod+shift+s",
    windows: "both",
    overDialog: true,
    run: () =>
      void saveAll().then(({ differing }) => {
        if (differing > 0) showToast("同じ文書を 2 か所で違う内容にしているため、片方だけを保存しました。残りは、その画面で保存してください");
      }),
  }),
  commands.item({ id: "navigation.back", title: "前の画面", keys: "mod+[", when: outsidePopover, run: () => historySteps.run(-1) }),
  commands.item({ id: "navigation.forward", title: "次の画面", keys: "mod+]", when: outsidePopover, run: () => historySteps.run(1) }),
  commands.item({
    id: REFRESH_COMMAND_ID,
    title: "いま見ているものを取り直す",
    // ピントのある所が受ける（ブラウザのタブはページを読み込み直す）。受けなければピントのある範囲（タブ・ツールパネルの画面・ダイアログ・ポップオーバーなど）の
    // 取り直すボタンを押し、なければ何もしない（Kickoff の画面全体は、アプリのメニューの「表示」からキーなしで）
    keys: "mod+r",
    windows: "both",
    overDialog: true,
    run: () => refreshFocused.run() || pressFocusedRefresh(),
  }),
  commands.item({
    id: DEVTOOLS_MENU_ID,
    title: "開発者ツールを開く・閉じる",
    // ブラウザのタブにピントがあれば、そのページの開発者ツール（ボタンと同じ所に出す）。なければキーを使わず、アプリのメニューが Kickoff の画面の開発者ツールを開く
    // ⌥ を押すと出る文字が変わるので、キーの位置で書く
    keys: "alt+mod+code:KeyI",
    windows: "both",
    overDialog: true,
    run: () => devtoolsOfFocused.run(),
  }),
  appMenuItems.item({ id: REFRESH_COMMAND_ID, place: "view", order: 10 }),
  appMenuItems.item({ id: DEVTOOLS_MENU_ID, place: "view", order: 30 }),
  ...[menuKeys, popoverKeys, dialogKeys, pickerKeys, paletteFilterKeys, treeKeys, itemKeys, selectKeys, fieldKeys, findKeys, tabsKeys, verticalTabsKeys, imageKeys, documentKeys, editorKeys, linkKeys, appMenuKeys, macKeys].flatMap((group) => keyItems(group)),
];
