// ブラウザのタブのキー: ⌘R（殻の「いま見ているものを取り直す」）でページを読み込み直す・⇧⌘R でキャッシュを使わずに・⌥⌘I（殻の「開発者ツールを開く・閉じる」）で
// このページの開発者ツール（ボタンと同じ所に出す）。⌘L で URL の欄へ・⌘[ ⌘] でページの戻る・進む・⌘T で新しいブラウザのタブ（keys.ts）。
// どれもピントがこのタブの中（ページ・URL の欄・ツールバー）にあるときだけ。ページにピントがあると画面の keydown に届かないので、ページが使わなかったキーは
// アプリのメニューから届く（⌘R・⇧⌘R・⌥⌘I はメニューの項目から殻のコマンドの run・hardReloadOfFocused へ、ほかは webview の要素で押したキーとして）
import type { WebviewTag } from "electron";
import type { KeyboardEvent, RefObject } from "react";
import { commandHandler, devtoolsOfFocused, matchKeyOf, refreshFocused, useCommandHandler, type LocalKey } from "@/foundation/ui/commands";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import { redispatchKey } from "@/foundation/ui/lib/keys";
import { behindModal } from "@/foundation/ui/lib/overlays";
import { browserKeys } from "./keys";

/** キャッシュを使わずに読み込み直す（アプリのメニューの項目が呼ぶ。ピントのあるブラウザのタブだけが受ける） */
export const hardReloadOfFocused = commandHandler();

/** タブの部品が持つ操作（ツールバーのボタンと同じ動き） */
interface BrowserTabActions {
  toggleDevtools(): void;
  /** URL の欄にピントを移し、文を選ぶ */
  focusAddress(): void;
  /** ページの戻る・進む（戻れない・進めないときは何もしない） */
  back(): void;
  forward(): void;
  /** 新しいブラウザのタブ（空のページで URL の欄へ）を、このタブと同じペインに開く */
  newTab(): void;
}

/**
 * ブラウザのタブのキーを受ける（表に出ている間だけ）。返すのはタブの根に付ける keydown（URL の欄・ツールバーで押したキーと、
 * ページの中で押してページが使わなかったキー）。同じキーのどこでも効く操作（チャット欄へ・前の画面など）より先に受け、
 * 戻れない・進めないときもキーを使い切る（ページを見ているときに Kickoff の画面が前に戻らないように）
 */
export function useBrowserKeys(paneRef: RefObject<HTMLElement | null>, view: RefObject<WebviewTag | null>, visible: boolean, actions: BrowserTabActions) {
  /** ピントがこのタブの中か（ページにピントがあれば、webview の要素がピントを持つ） */
  const focused = () => paneRef.current?.contains(document.activeElement) === true;
  const act = (fn: () => void) => () => {
    if (!focused()) return false;
    fn();
    return true;
  };
  /** キャッシュを使わずに読み込み直す（アプリのメニューから届いたときと、タブの中で押したときで同じ動きにする） */
  const hardReload = () => view.current?.reloadIgnoringCache();
  useCommandHandler(refreshFocused, act(() => view.current?.reload()), visible);
  useCommandHandler(hardReloadOfFocused, act(hardReload), visible);
  useCommandHandler(devtoolsOfFocused, act(actions.toggleDevtools), visible);
  const keyActions: { key: LocalKey; run: () => void }[] = [
    { key: browserKeys.hardReload, run: hardReload },
    { key: browserKeys.focusAddress, run: actions.focusAddress },
    { key: browserKeys.back, run: actions.back },
    { key: browserKeys.forward, run: actions.forward },
    { key: browserKeys.newTab, run: actions.newTab },
  ];
  return (e: KeyboardEvent) => {
    const hit = keyActions.find((action) => matchKeyOf(e, action.key));
    if (!hit) return;
    e.preventDefault();
    hit.run();
  };
}

/** ピントのあるペインで見ているブラウザのタブ（分けていなければ、見えているタブ） */
const shownBrowserPane = (): Element | null =>
  document.querySelector(".panel-tab-page.pane-focused:not([hidden]) .browser-pane") ?? document.querySelector(".panel-tab-page:not([hidden]) .browser-pane");

/**
 * ブラウザの別ウィンドウ: ピントがタブの中身の外（タブの列・どこにもない）でも、ブラウザのタブのキー（keys.ts）を、ピントのあるペインで見ているタブで受ける
 * （ウィンドウ全体がブラウザなので。⌘W のあとの ⌘T で新しいタブ・タブを押したあとの ⌘L で URL の欄へ）。そのタブで押したキーとして渡し直し、
 * どこでも効くキーより先に受ける（捕捉の段階）。タブの中身の中はそのタブが受け、ダイアログ・メニューの中では受けない
 */
export function useBrowserWindowKeys(): void {
  useWindowEvent(
    "keydown",
    (e) => {
      if (e.defaultPrevented || !Object.values(browserKeys).some((key) => matchKeyOf(e, key))) return;
      if (e.target instanceof Element && e.target.closest(".browser-pane, dialog, [role=dialog], [role=menu]")) return;
      const pane = shownBrowserPane();
      if (!pane || behindModal(pane) || !redispatchKey(pane, e)) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
    true,
  );
}
