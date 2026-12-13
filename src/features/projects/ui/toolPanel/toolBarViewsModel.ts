// ツールバーの決まり（純粋）: まとまり・見えている画面の並び・アイコンを押したときの開き方・画面を開く・閉じるキーの表示。
// ツールバー（ToolBar）・⌘1〜⌘9・⌘K の画面の行が同じものを読む
import type { PaneButtonAction } from "@shared/foundation/paneButton";
import { flatTabOrder, type TabGroup } from "./toolBarOrder";

/** ⌘1〜⌘9 で開ける数（10 番目から後ろは番号のキーがない） */
export const TOOL_VIEW_DIGITS = 9;

/**
 * ツールバーのまとまり。views: このプロジェクトでツールパネルに出せる画面・all: 並べ替えの全体のまとまり（共通でも絞らない）。
 * own はいつも先頭の画面（ブラウザ = keepAlive。並べ替えない）、toolBar は all から出せない画面（共通の Git・DB など）を除いたまとまり
 * （中身がなくなったまとまりは出さない。まとまりの名前などはそのまま）
 */
export function toolBarGroupsOf<V extends { id: string; keepAlive?: boolean }, G extends TabGroup<{ tab: string }>>(views: readonly V[], all: readonly G[]): { own: V[]; toolBar: G[] } {
  const shown = new Set(views.map((v) => v.id));
  const toolBar = all.flatMap((g) => {
    const tabs = g.tabs.filter((t) => shown.has(t.tab));
    return tabs.length > 0 ? [{ ...g, tabs }] : [];
  });
  return { own: views.filter((v) => v.keepAlive), toolBar };
}

/** ツールバーに見えている画面の名前の並び（ToolBar が描く並び: いつも先頭の画面 own、その後ろは覚えた並びで並べたまとまり ordered。⌘1〜⌘9 の番号もこの並び） */
export const toolBarViewOrder = (own: readonly { id: string }[], ordered: readonly TabGroup<{ tab: string }>[]): string[] => [...own.map((v) => v.id), ...flatTabOrder(ordered)];

/**
 * ツールバーのアイコンを押したときの開き方（opensWindow: ツールパネルの別ウィンドウに開く・closesOnRepeat: 開いている中身をもう一度押すと閉じる）。
 * ToolBar のアイコンとキー、⌘K の画面の行（↵ の開く所と、行の右のキー）が読む。
 * inWindow: ツールパネルの別ウィンドウの中・held: ツールパネルを別ウィンドウへ移している・buttonAction: 右上のツールパネルのボタンの既定の動き・canPopout: 別ウィンドウを開けるか
 */
export function toolBarOpening({ inWindow, held, buttonAction, canPopout }: { inWindow: boolean; held: boolean; buttonAction: PaneButtonAction; canPopout: boolean }): {
  opensWindow: boolean;
  closesOnRepeat: boolean;
} {
  // ボタンの既定の動きが別ウィンドウなら、どのアイコンもツールパネルの別ウィンドウに開く（ボタンと同じ動きにそろえる。別ウィンドウを開けない画面（ブラウザで開いたもの）では欄で開く）
  const opensWindow = !inWindow && buttonAction === "window" && canPopout;
  // 閉じるのはメインのウィンドウの欄に開いているときだけ（別ウィンドウの中・移している間・別ウィンドウに開くときは、切り替えるだけ）
  return { opensWindow, closesOnRepeat: !held && !inWindow && !opensWindow };
}

/**
 * 画面を開く・閉じるキーの並び（ツールバーのアイコンの説明と ⌘K の画面の行で同じ。押してその画面が開く・閉じるキーだけ。表示の文字でもキーの書き方でもよい）。
 * nth: ⌘1〜⌘9 の項目のいまのキー（書いた順で 9 つずつ。修飾キーの組を 2 つ付けていれば 18）・at: その画面の並びの位置（0 から）・own: toolViews.<画面> のキー・
 * open: その画面を開くほかの操作のキー（検索の ⇧⌘F）・closes: いま押すと閉じる（開くだけのほかの操作のキーは、押しても閉じないので添えない）
 */
export function toolViewKeysOf<T>({ nth, at, own, open, closes }: { nth: readonly T[]; at: number; own: readonly T[]; open: readonly T[]; closes: boolean }): T[] {
  // 10 番目から後ろは番号のキーがない。組が 2 つ以上なら、どの組でも同じ位置の番号
  const digits = at >= 0 && at < TOOL_VIEW_DIGITS ? nth.filter((_, i) => i % TOOL_VIEW_DIGITS === at) : [];
  return [...digits, ...own, ...(closes ? [] : open)];
}
