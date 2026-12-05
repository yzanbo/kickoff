import type { MenuItemConstructorOptions } from "electron";
import type { AppMenuItemSpec, AppMenuPassKey, AppMenuPlace } from "@shared/foundation/ipc";
import { CLOSE_WINDOW_ACCELERATOR } from "./firstKeys";

// アプリのメニュー（Mac のメニューバー）の並び（Electron に依らないのでテストする。作るのは appMenu.ts）。
// 項目の名前は日本語（Mac が足す項目は Mac の言葉のまま）。決まったキーは画面のキーの登録の一覧の変えられないキー（foundation/ui/shell/appMenuKeys.ts）と同じにする

export interface AppMenuParts {
  /** アプリの名前（「Kickoff について」「Kickoff を終了」など） */
  appName: string;
  /** アプリの名前のメニューの「Kickoff について」の下に足す項目（機能の部品。更新の「アップデートを確認…」） */
  appItems: MenuItemConstructorOptions[];
  /** ヘルプに足す項目（機能の部品。診断の「性能の記録を取る」など） */
  helpItems: MenuItemConstructorOptions[];
  /** 画面の操作の項目（画面が setItems で渡したもの） */
  items: readonly AppMenuItemSpec[];
  /** 入れ子の文書が使わなかったときに画面へ戻すキー（画面が setItems で渡したもの。隠した項目で受ける） */
  passKeys: readonly AppMenuPassKey[];
  /** 画面の操作の項目が選ばれた・キーがメニューに届いた */
  run(id: string): void;
  /** 戻すキーが隠した項目に届いた（キーの書き方） */
  pass(combo: string): void;
  /** 「Kickoff の画面を読み込み直す」が選ばれた */
  reload(): void;
}

/**
 * その場所の画面の操作の項目。キーが 2 つ以上なら 2 つ目からは隠した項目で受ける（メニューの項目はキーを 1 つしか持てない。
 * Mac では隠した項目のキーも効く）。メニューで受けられるキーがなければキーのない項目
 */
function placed(items: readonly AppMenuItemSpec[], place: AppMenuPlace, run: (id: string) => void): MenuItemConstructorOptions[] {
  return items
    .filter((item) => item.place === place)
    .flatMap(({ id, label, accelerators: [first, ...rest] }): MenuItemConstructorOptions[] => [
      { label, ...(first === undefined ? {} : { accelerator: first }), click: () => run(id) },
      ...rest.map((accelerator): MenuItemConstructorOptions => ({ label, accelerator, visible: false, acceleratorWorksWhenHidden: true, click: () => run(id) })),
    ]);
}

/**
 * 戻すキーの隠した項目（Mac では隠した項目のキーも効く）。画面の操作の項目のキーは除く（その項目が受ける）。
 * 決まった項目より後ろに置くので、同じキーの決まった項目があればそちらが受ける
 */
function passItems(passKeys: readonly AppMenuPassKey[], items: readonly AppMenuItemSpec[], pass: (combo: string) => void): MenuItemConstructorOptions[] {
  const taken = new Set(items.flatMap((item) => item.accelerators));
  return passKeys
    .filter((k) => !taken.has(k.accelerator))
    .map(({ combo, accelerator }): MenuItemConstructorOptions => ({ label: "入れ子の文書から戻すキー", accelerator, visible: false, acceleratorWorksWhenHidden: true, click: () => pass(combo) }));
}

const SEPARATOR: MenuItemConstructorOptions = { type: "separator" };
/** 項目があれば、後ろに区切りを付ける */
const withSeparator = (list: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => (list.length > 0 ? [...list, SEPARATOR] : []);

/**
 * アプリのメニューの並び（アプリの名前・ファイル・編集・表示・ウィンドウ・ヘルプ）。画面の操作の項目は、その場所の決まった項目より上に置く。
 * ⌘W はタブを閉じる操作（画面の項目）に譲り、ウィンドウを閉じるのは ⇧⌘W。⌘R・⌥⌘I も画面の項目（ブラウザのページの読み込み直し・開発者ツール）にし、
 * Kickoff の画面全体の読み込み直しは、固まったときの立て直し用にキーなしで残す。入れ子の文書から戻すキーは「表示」の最後に隠して置く
 */
export function appMenuTemplate({ appName, appItems, helpItems, items, passKeys, run, pass, reload }: AppMenuParts): MenuItemConstructorOptions[] {
  return [
    {
      role: "appMenu",
      submenu: [
        { role: "about", label: `${appName} について` },
        ...appItems,
        ...placed(items, "app", run),
        SEPARATOR,
        { role: "services", label: "サービス" },
        SEPARATOR,
        { role: "hide", label: `${appName} を隠す` },
        { role: "hideOthers", label: "ほかを隠す" },
        { role: "unhide", label: "すべてを表示" },
        SEPARATOR,
        { role: "quit", label: `${appName} を終了` },
      ],
    },
    {
      label: "ファイル",
      submenu: [...withSeparator(placed(items, "file", run)), { role: "close", label: "ウィンドウを閉じる", accelerator: CLOSE_WINDOW_ACCELERATOR }],
    },
    {
      // Mac は「編集」という名前のメニューに「音声入力」「絵文字と記号」を足す（日本語の名前で足すかは Mac の言語による）
      label: "編集",
      submenu: [
        { role: "undo", label: "取り消す" },
        { role: "redo", label: "やり直す" },
        SEPARATOR,
        { role: "cut", label: "カット" },
        { role: "copy", label: "コピー" },
        { role: "paste", label: "ペースト" },
        { role: "pasteAndMatchStyle", label: "ペーストしてスタイルを合わせる" },
        { role: "delete", label: "削除" },
        { role: "selectAll", label: "すべてを選択" },
        SEPARATOR,
        { label: "スピーチ", submenu: [{ role: "startSpeaking", label: "読み上げを開始" }, { role: "stopSpeaking", label: "読み上げを停止" }] },
      ],
    },
    {
      label: "表示",
      submenu: [
        ...placed(items, "view", run),
        { label: `${appName} の画面を読み込み直す`, click: reload },
        SEPARATOR,
        { role: "resetZoom", label: "実際のサイズ" },
        { role: "zoomIn", label: "拡大" },
        { role: "zoomOut", label: "縮小" },
        SEPARATOR,
        { role: "togglefullscreen", label: "フルスクリーンにする・戻す" },
        ...passItems(passKeys, items, pass),
      ],
    },
    {
      // Mac が開いているウィンドウの一覧を足す
      role: "windowMenu",
      label: "ウィンドウ",
      submenu: [{ role: "minimize", label: "しまう" }, { role: "zoom", label: "拡大／縮小" }, SEPARATOR, { role: "front", label: "すべてを手前に移動" }],
    },
    // Mac がヘルプの検索の欄を足す
    { role: "help", label: "ヘルプ", submenu: helpItems },
  ];
}

/** 同じ画面の操作の項目・戻すキーか（同じなら作り直さない。キーを変えていないのに作り直すと、開いているメニューが閉じる） */
export const sameMenuItems = <T extends AppMenuItemSpec | AppMenuPassKey>(a: readonly T[], b: readonly T[]): boolean => JSON.stringify(a) === JSON.stringify(b);
