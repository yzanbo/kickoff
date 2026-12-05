// ブラウザのタブのキー: ⌘R（殻の「いま見ているものを取り直す」）でページを読み込み直す・⇧⌘R でキャッシュを使わずに・⌥⌘I（殻の「開発者ツールを開く・閉じる」）で
// このページの開発者ツール（ボタンと同じ所に出す）。どれもピントがこのタブの中（ページ・URL の欄・ツールバー）にあるときだけ。
// ページにピントがあると画面の keydown に届かないので、ページが使わなかったキーはアプリのメニューから届く（殻のコマンドの run・hardReloadOfFocused）
import type { WebviewTag } from "electron";
import type { KeyboardEvent, RefObject } from "react";
import { commandHandler, matchKeyOf, useCommandHandler } from "@/foundation/ui/commands";
import { devtoolsOfFocused, refreshFocused } from "@/foundation/ui/shell/focusedActions";
import { browserKeys } from "./keys";

/** キャッシュを使わずに読み込み直す（アプリのメニューの項目が呼ぶ。ピントのあるブラウザのタブだけが受ける） */
export const hardReloadOfFocused = commandHandler();

/** ブラウザのタブのキーを受ける（表に出ている間だけ）。返すのはタブの根に付ける keydown（URL の欄・ツールバーで押した ⇧⌘R） */
export function useBrowserKeys(paneRef: RefObject<HTMLElement | null>, view: RefObject<WebviewTag | null>, visible: boolean, toggleDevtools: () => void) {
  /** ピントがこのタブの中か（ページにピントがあれば、webview の要素がピントを持つ） */
  const focused = () => paneRef.current?.contains(document.activeElement) === true;
  const act = (fn: () => void) => () => {
    if (!focused()) return false;
    fn();
    return true;
  };
  useCommandHandler(refreshFocused, act(() => view.current?.reload()), visible);
  useCommandHandler(hardReloadOfFocused, act(() => view.current?.reloadIgnoringCache()), visible);
  useCommandHandler(devtoolsOfFocused, act(toggleDevtools), visible);
  return (e: KeyboardEvent) => {
    if (!matchKeyOf(e, browserKeys.hardReload)) return;
    e.preventDefault();
    view.current?.reloadIgnoringCache();
  };
}
