/** ツールバーのタブ（並べ替えの tab はツールパネルの中身の名前 = 画面の表の名前） */
export interface ToolBarTab<I> {
  tab: string;
  label: string;
  icon: I;
}

/** ツールバーのまとまり */
export interface ToolBarGroup<I> {
  key: string;
  label: string;
  tabs: ToolBarTab<I>[];
}

/**
 * ツールバーのまとまり（純粋な関数）。並べ替えの全体のまとまりから、このプロジェクトで出せない画面（共通の Git・DB など。inToolBar が false）を除き、
 * 中身がなくなったまとまりは出さない（ブラウザはツールバーの先頭に別に置く）
 */
export function toolBarGroupsOf<I>(
  groups: readonly { key: string; label: string; tabs: readonly { tab: string; label: string; tip?: string; icon: I }[] }[],
  inToolBar: (tab: string) => boolean,
): ToolBarGroup<I>[] {
  return groups.flatMap((g) => {
    const tabs = g.tabs.flatMap((t) => (inToolBar(t.tab) ? [{ tab: t.tab, label: t.tip ?? t.label, icon: t.icon }] : []));
    return tabs.length > 0 ? [{ key: g.key, label: g.label, tabs }] : [];
  });
}
