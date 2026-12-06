// タブの列の見た目の並び（チャットのパネルはまとまりごとに並べ替えるので、ペインの並びと違う）。タブの列が data-pane-id、タブが data-tab-key を持つ。
// 次・前のタブ（./neighborTab の showNeighborTab）は、この並びで隣へ動く

/** タブの要素に付ける属性（見た目の並びを読むため） */
export const tabKeyAttrs = (key: string) => ({ "data-tab-key": key });

/** 要素が入っている、ペインで選んでいるタブ（タブの列のタブ）のキー。選んでいないタブ・タブの列の外なら null（ほかの機能がタブの列のクラス名を直に書かないよう、ここで引く） */
export const activeTabKeyOf = (target: Element): string | null => target.closest<HTMLElement>(".panel-tab.active[data-tab-key]")?.dataset.tabKey ?? null;

/** 欄 panel のペイン paneId のタブの列（入れ子の欄のペインも同じ ID を持つので、いちばん内側の欄がこの欄のものだけ） */
function tabBarOf(panel: string, paneId: string): HTMLElement | undefined {
  const root = document.querySelector<HTMLElement>(`[data-panel-key="${CSS.escape(panel)}"]`);
  if (!root) return undefined;
  return [...root.querySelectorAll<HTMLElement>(`[data-pane-id="${CSS.escape(paneId)}"]`)].find((el) => el.closest("[data-panel-key]") === root);
}

/** タブの列にいま並んでいるタブのキー（見た目の順。列が描かれていなければ null） */
export function shownTabOrder(panel: string, paneId: string): string[] | null {
  const bar = tabBarOf(panel, paneId);
  return bar ? [...bar.querySelectorAll<HTMLElement>("[data-tab-key]")].flatMap((el) => el.dataset.tabKey ?? []) : null;
}

/** タブの名前のボタン（キーでタブを替えたとき、ピントを移す先。名前を変えている途中のタブにはない） */
export const tabButtonOf = (panel: string, paneId: string, key: string): HTMLElement | null =>
  tabBarOf(panel, paneId)?.querySelector<HTMLElement>(`[data-tab-key="${CSS.escape(key)}"] .panel-tab-label`) ?? null;
