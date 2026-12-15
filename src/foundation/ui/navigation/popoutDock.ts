// 別ウィンドウを閉じる・中身をメインのウィンドウの元の欄へ戻す（「右の欄に戻す」）。戻すときは、メインのウィンドウが開き直し終えた知らせ（docked）を待ってから閉じる
import { realTimers, type Timers } from "@shared/foundation/time";
import { popoutKey, popoutKindOf, type PopoutKind, type PopoutRoute } from "./popout";
import { onWindowMessage, postToMainWindow } from "./windowBus";

/** メインのウィンドウ: 別ウィンドウの中身を元の欄で開き直す（種類の dock。メインのウィンドウの知らせの受け手が呼び、済んだら docked を送る） */
export async function dockPopout(route: PopoutRoute): Promise<void> {
  const kind = popoutKindOf(route.kind) as PopoutKind | undefined;
  if (kind?.canDock && !kind.canDock(route as never)) return;
  await kind?.dock?.(route as never);
}

/** docked を待つ上限（メインのウィンドウが応えなくても閉じる） */
export const DOCK_WAIT_MS = 3000;

/** このウィンドウを閉じる（閉じ方を聞かない。デスクトップアプリでなければ、ふつうに閉じる） */
export const closeSelf = (): void => void (window.kickoff ? window.kickoff.windows.closeSelf() : window.close());

/** 戻し終えた知らせ（key の docked）が届いたら・waitMs たったら、このウィンドウを閉じる（onDocked は知らせの受け方・timers は時計。テストが差し替える） */
export function closeWhenDocked(
  key: string,
  waitMs = DOCK_WAIT_MS,
  onDocked: (handler: (m: { key: string }) => void) => () => void = (handler) => onWindowMessage("docked", handler),
  timers: Pick<Timers, "timer"> = realTimers,
): void {
  const cancel = timers.timer(closeSelf, waitMs);
  const off = onDocked((m) => {
    if (m.key !== key) return;
    cancel();
    off();
    closeSelf();
  });
}

/** 別ウィンドウ: 中身をメインのウィンドウの元の欄で開き直すよう頼み、docked を waitMs まで待って閉じる */
export function dockAndClose(route: PopoutRoute, opts: { waitMs?: number } = {}): void {
  closeWhenDocked(popoutKey(route), opts.waitMs);
  postToMainWindow("dockPopout", { route });
}

/** メインのウィンドウ: 別ウィンドウが閉じたら（落ちた・画面が知らせられずに閉じたときも。メインプロセスから）そのパスを知らせる。やめるときは返り値を呼ぶ */
export const onPopoutClosed = (handler: (path: string) => void): (() => void) | undefined => window.kickoff?.windows.onPopoutClosed(handler);
