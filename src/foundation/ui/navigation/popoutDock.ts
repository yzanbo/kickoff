// 別ウィンドウを閉じる・中身をメインのウィンドウの元の欄へ戻す（「右の欄に戻す」）。戻すときは、メインのウィンドウが開き直し終えた知らせ（docked）を待ってから閉じる
import { realTimers, type Timers } from "@shared/foundation/time";
import { popoutKey, popoutKindOf, type PopoutKind, type PopoutRoute } from "./popout";
import { askMainWindow, mainWindowTook } from "./mainWindow";
import { onWindowMessage } from "./windowBus";

/** メインのウィンドウ: 別ウィンドウの中身を元の欄で順に開き直す（種類の dock。メインのウィンドウの知らせの受け手が呼び、済んだら docked を送る）。1 つに失敗しても、残りは開き直す */
export async function dockPopouts(routes: readonly PopoutRoute[]): Promise<void> {
  for (const route of routes) {
    const kind = popoutKindOf(route.kind) as PopoutKind | undefined;
    if (kind?.canDock && !kind.canDock(route as never)) continue;
    try {
      await kind?.dock?.(route as never);
    } catch (e) {
      console.error("[popout] 欄に戻せませんでした", e);
    }
  }
}

/** docked を待つ上限（メインのウィンドウが応えなくても閉じる） */
export const DOCK_WAIT_MS = 3000;

/** このウィンドウを閉じる（閉じ方を聞かない。デスクトップアプリでなければ、ふつうに閉じる） */
export const closeSelf = (): void => void (window.kickoff ? window.kickoff.windows.closeSelf() : window.close());

/** メインのウィンドウに頼んだことが受け取られてから、このウィンドウを閉じる（先に閉じると、メインのウィンドウを開き直している間の頼みも一緒になくなる） */
export const closeSelfWhenTaken = (): void => void mainWindowTook().then((ok) => ok && closeSelf());

/**
 * 戻し終えた知らせ（key の docked）が届いたら、このウィンドウを閉じる。応えがなくても、DOCK_WAIT_MS たったら閉じる。
 * taken（戻す頼みが受け取られたか）を渡せば、受け取られてから数える（閉じていたメインのウィンドウは開くのに時間がかかり、先に閉じると、頼みも中身
 * （ターミナルのシェルなど）も一緒になくなる）。受け取られずに終わったら閉じない（onDocked は知らせの受け方・timers は時計。テストが差し替える）
 */
export function closeWhenDocked(
  key: string,
  taken: Promise<boolean> | null,
  onDocked: (handler: (m: { key: string }) => void) => () => void = (handler) => onWindowMessage("docked", handler),
  timers: Pick<Timers, "timer"> = realTimers,
): void {
  let closed = false;
  let cancel = () => {};
  const close = () => {
    if (closed) return;
    closed = true;
    cancel();
    off();
    closeSelf();
  };
  const off = onDocked((m) => {
    if (m.key === key) close();
  });
  const count = () => {
    if (!closed) cancel = timers.timer(close, DOCK_WAIT_MS);
  };
  if (taken) void taken.then((ok) => (ok ? count() : off()));
  else count();
}

/** 別ウィンドウ: 中身をメインのウィンドウの元の欄で開き直すよう頼み、開き直し終えるのを待って閉じる */
export function dockAndClose(route: PopoutRoute): void {
  const key = popoutKey(route);
  closeWhenDocked(key, askMainWindow("dockPopout", { key, routes: [route] }));
}

/** メインのウィンドウ: 別ウィンドウが閉じたら（落ちた・画面が知らせられずに閉じたときも。メインプロセスから）そのパスを知らせる。やめるときは返り値を呼ぶ */
export const onPopoutClosed = (handler: (path: string) => void): (() => void) | undefined => window.kickoff?.windows.onPopoutClosed(handler);
