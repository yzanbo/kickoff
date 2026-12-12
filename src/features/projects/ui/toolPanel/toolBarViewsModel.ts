// ツールバーに見えている画面の並びと、画面を開く・閉じるキーの表示（純粋）。ツールバー（ToolBar）・⌘1〜⌘9・⌘K の画面の行が同じ決まりで読む
import { applyTabOrder, flatTabOrder, type TabGroup } from "./toolBarOrder";

/** ⌘1〜⌘9 で開ける数（10 番目から後ろは番号のキーがない） */
export const TOOL_VIEW_DIGITS = 9;

/**
 * ツールバーに見えている画面の名前の並び（ToolBar が描く並びと同じ: いつも先頭の画面（ブラウザ = keepAlive）、その後ろは出せる画面だけのまとまりを覚えた並びで）。
 * views: このプロジェクトで出せる画面・all: 並べ替えの全体のまとまり（共通でも絞らない）・saved: 覚えた並び
 */
export function toolBarViewOrder(views: readonly { id: string; keepAlive?: boolean }[], all: readonly TabGroup<{ tab: string }>[], saved: readonly string[]): string[] {
  const shown = new Set(views.map((v) => v.id));
  // 出せない画面を除き、中身がなくなったまとまりは出さない（toolBarGroupsOf と同じ。除いてから並べるので、まとまりの位置も ToolBar と同じ）
  const groups = all.flatMap((g) => {
    const tabs = g.tabs.filter((t) => shown.has(t.tab));
    return tabs.length > 0 ? [{ key: g.key, tabs }] : [];
  });
  return [...views.filter((v) => v.keepAlive).map((v) => v.id), ...flatTabOrder(applyTabOrder(groups, saved))];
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
