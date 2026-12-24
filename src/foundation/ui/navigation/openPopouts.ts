// 開いている別ウィンドウの一覧（持ち主はメインプロセス。メインのウィンドウも別ウィンドウも、同じ一覧を読む）。
// 流れの中のカードが「別ウィンドウで表示中」を出し、同じものを右の欄などにもう 1 つ開かないために使う
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { parsePopout, popoutKey, popoutPath, type PopoutRoute } from "./popout";
import { MAIN_WINDOW_ID } from "./windowId";

const NONE: ReadonlySet<string> = new Set();
/** 開いている別ウィンドウの route（開いたときの URL のハッシュ） */
const openRoutes = createCell<ReadonlySet<string>>(NONE);
let watching = false;

/** メインプロセスの一覧を読み、変わるたびに受ける（アプリで 1 回。デスクトップアプリでなければ空のまま。windowIsOpen で聞く前に読み始めておく） */
export function watchPopouts() {
  if (watching) return;
  watching = true;
  const windows = globalThis.window?.kickoff?.windows;
  if (!windows) return;
  // 読んでいる間に知らせが届いたら、知らせのほうが新しいので、読んだ一覧では上書きしない
  let told = false;
  windows.onPopoutsChanged((routes) => {
    told = true;
    openRoutes.set(new Set(routes));
  });
  void windows
    .listPopouts()
    .then((routes) => !told && openRoutes.set(new Set(routes)))
    .catch(() => {});
}

/** その行き先の別ウィンドウが、一覧の中にあるか（開くときに渡すのと同じ URL のハッシュで比べる） */
export function isPopoutOpen(routes: ReadonlySet<string>, route: PopoutRoute): boolean {
  return routes.has(popoutPath(route));
}

/** その行き先を、いま別ウィンドウで開いているか（押したときに確かめる。描く部品は usePopoutOpen） */
export function popoutIsOpen(route: PopoutRoute): boolean {
  watchPopouts();
  return isPopoutOpen(openRoutes.get(), route);
}

/** その行き先を、いま別ウィンドウで開いているか（開いた・閉じたら描き直す） */
export function usePopoutOpen(route: PopoutRoute): boolean {
  useEffect(watchPopouts, []);
  const path = popoutPath(route);
  return useCell(openRoutes, (routes) => routes.has(path));
}

/** その行き先の別ウィンドウが閉じたら 1 回呼ぶ（開くのと同時に見始めてよい。一覧に出るまでは待つ）。見るのをやめるときは返り値を呼ぶ */
export function onPopoutClosed(route: PopoutRoute, closed: () => void): () => void {
  watchPopouts();
  const path = popoutPath(route);
  let seen = openRoutes.get().has(path);
  const off = openRoutes.subscribe(() => {
    if (openRoutes.get().has(path)) seen = true;
    else if (seen) {
      off();
      closed();
    }
  });
  return off;
}

/** その ID のウィンドウ（thisWindowId）が開いているか（メインのウィンドウはいつも開いている。別ウィンドウは一覧で見る） */
export function windowIsOpen(id: string): boolean {
  watchPopouts();
  return id === MAIN_WINDOW_ID || openRoutes.get().has(id);
}

/** 開いている別ウィンドウ 1 つ（id はウィンドウの ID = 開いたときの URL のハッシュ、route はその行き先） */
export interface OpenPopout {
  id: string;
  route: PopoutRoute;
}

const parsed = (routes: ReadonlySet<string>): readonly OpenPopout[] =>
  [...routes].flatMap((id) => {
    const route = parsePopout(id);
    return route ? [{ id, route }] : [];
  });

/** 開いている別ウィンドウ（読めない行き先は除く。いまの一覧を読むだけ。変わったら知りたいときは subscribeOpenPopouts） */
export function openPopouts(): readonly OpenPopout[] {
  watchPopouts();
  return parsed(openRoutes.get());
}

/** 別ウィンドウが開いた・閉じたら listener を呼ぶ。やめるときは返り値を呼ぶ */
export function subscribeOpenPopouts(listener: () => void): () => void {
  watchPopouts();
  return openRoutes.subscribe(listener);
}

/** 開いている別ウィンドウ（読めない行き先は除く。開いた・閉じたら描き直す。⌘K が、ほかのウィンドウにあるものを探すとき） */
export function useOpenPopouts(): readonly OpenPopout[] {
  useEffect(watchPopouts, []);
  return parsed(useCell(openRoutes));
}

/**
 * そのウィンドウ（thisWindowId の ID）を前に出す。別ウィンドウは、開いたときと同じ行き先で頼むとメインプロセスが開いているものを前に出す。
 * もう閉じていれば何もしない（同じ行き先で新しく開き直さない）。返り値は頼んだか
 */
export function focusWindow(id: string): boolean {
  const windows = globalThis.window?.kickoff?.windows;
  const route = parsePopout(id);
  if (!windows || !windowIsOpen(id) || (id !== MAIN_WINDOW_ID && !route)) return false;
  void (route ? windows.openPopout(id, popoutKey(route), "", null) : windows.focusMain()).catch(() => {});
  return true;
}
