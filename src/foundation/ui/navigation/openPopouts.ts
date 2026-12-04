// 開いている別ウィンドウの一覧（持ち主はメインプロセス。メインのウィンドウも別ウィンドウも、同じ一覧を読む）。
// 流れの中のカードが「別ウィンドウで表示中」を出し、同じものを右の欄などにもう 1 つ開かないために使う
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { popoutPath, type PopoutRoute } from "./popout";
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

/** その ID のウィンドウ（thisWindowId）が開いているか（メインのウィンドウはいつも開いている。別ウィンドウは一覧で見る） */
export function windowIsOpen(id: string): boolean {
  watchPopouts();
  return id === MAIN_WINDOW_ID || openRoutes.get().has(id);
}
