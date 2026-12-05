// ⌘R（いま見ているものを取り直す。殻の項目は app/renderer/commands.ts）で、ピントのある範囲の取り直すボタン（RefreshButton）を押す。
// 範囲は、タブのページ・ツールパネルの画面・全の画面・別ウィンドウ（印 refreshScopeProps を持ち主が付ける）と、ダイアログ・ポップオーバー。
// 範囲の中の入れ子の範囲（チャットの中の右の欄など）のボタンは押さない。どの範囲にもなければ何もしない（ほかの所を勝手に取り直さない）
import { layersHolding } from "@/foundation/ui/hooks/useDismiss";
import { nearestIndex } from "./refreshKeyModel";

/** 取り直すボタンを探す範囲の印 */
const SCOPE_ATTR = "data-refresh-scope";
/** 範囲の入れ物の要素に広げて付ける props */
export const refreshScopeProps = { [SCOPE_ATTR]: "" } as const;
/** RefreshButton が付ける印 */
const BUTTON_ATTR = "data-refresh";
export const refreshButtonProps = { [BUTTON_ATTR]: "" } as const;

const SCOPE = `dialog, [popover], [${SCOPE_ATTR}]`;
const scopeOf = (el: Element): Element | null => el.closest(SCOPE);

/** 最後に押した・ピントが入った要素と、そのときの範囲（ピントが中身ごと消えたとき（取り直した一覧の行など）は範囲で探す） */
let lastTouched: { el: Element; scope: Element | null } | null = null;
let watching = false;

/** 押した・ピントが入った要素を覚え始める（取り直すボタンが出たときに 1 回。ウィンドウごと） */
export function watchRefreshAnchor(): void {
  if (watching) return;
  watching = true;
  for (const type of ["pointerdown", "focusin"] as const)
    window.addEventListener(type, (e) => {
      if (e.target instanceof Element) lastTouched = { el: e.target, scope: scopeOf(e.target) };
    }, true);
}

/** キーの相手: ピントのある要素。ピントがどこにもなければ（押せない所を押した・中身が消えた）、最後に押した・ピントが入った要素か、その範囲 */
function anchorOf(): Element | null {
  const active = document.activeElement;
  if (active && active !== document.body) return active;
  if (lastTouched?.el.isConnected) return lastTouched.el;
  return lastTouched?.scope?.isConnected ? lastTouched.scope : null;
}

/** 範囲の根の下から el までの祖先の並び（el を含む。el が範囲そのものなら空） */
function pathFrom(scope: Element, el: Element): Element[] {
  const path: Element[] = [];
  for (let at: Element | null = el; at && at !== scope; at = at.parentElement) path.unshift(at);
  return path;
}

/** 範囲の中の見えている取り直すボタン（入れ子の範囲の中のものを除く） */
const buttonsIn = (scope: Element): HTMLButtonElement[] =>
  [...scope.querySelectorAll<HTMLButtonElement>(`button[${BUTTON_ATTR}]`)].filter((b) => scopeOf(b) === scope && b.checkVisibility() && !b.closest("[inert]"));

/**
 * ピントのある範囲の取り直すボタンのうち、ピントにいちばん近いものを押す（ボタンを押したのと同じ。確かめるボタンはキーでも確かめる）。
 * 開いたポップオーバーは、開いたボタンにピントがあっても先に見る（ポップオーバーはピントを取らない）。
 * 取り直している間（押せない）は押さずに受ける。範囲に取り直すボタンがなければ false
 */
export function pressFocusedRefresh(): boolean {
  const anchor = anchorOf();
  if (!anchor) return false;
  const opened = layersHolding(anchor).flatMap((els) => els.filter((el) => el.matches("[popover]") && !el.contains(anchor)));
  const own = scopeOf(anchor);
  const scopes: { scope: Element; path: Element[] }[] = [...opened.map((scope) => ({ scope, path: [] })), ...(own ? [{ scope: own, path: pathFrom(own, anchor) }] : [])];
  for (const { scope, path } of scopes) {
    const buttons = buttonsIn(scope);
    const at = nearestIndex(path, buttons.map((b) => pathFrom(scope, b)));
    if (at === null) continue;
    if (!buttons[at].disabled) buttons[at].click();
    return true;
  }
  return false;
}
