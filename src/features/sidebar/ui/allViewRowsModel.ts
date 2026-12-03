// 左のサイドバーの上の「全」の行（全プロジェクト・全ノートなど。projects の表 allViews）のどれを出すか（純粋）

/** 行ごとの表示の覚え（画面の id → 出すか。既定と違うものだけを持つ） */
export type AllViewShown = Readonly<Record<string, boolean>>;

/** 決めるのに要る画面の形（表の項目） */
interface AllViewRow {
  id: string;
  defaultShown: boolean;
}

/** その行を出すか（覚えがなければ表の既定） */
export const isAllViewShown = (view: AllViewRow, shown: AllViewShown): boolean => shown[view.id] ?? view.defaultShown;

/** 出す行（views はこのウィンドウで使える画面を表の並びで渡す。使えない画面は覚えによらず出さない） */
export const shownAllViews = <T extends AllViewRow>(views: readonly T[], shown: AllViewShown): T[] => views.filter((v) => isAllViewShown(v, shown));

/** 行の表示を変えた覚え（既定と同じになったら覚えを消す。あとで既定を変えたとき、触っていない行はそれに従う） */
export function withAllViewShown(shown: AllViewShown, view: AllViewRow, on: boolean): AllViewShown {
  const rest = Object.fromEntries(Object.entries(shown).filter(([id]) => id !== view.id));
  return on === view.defaultShown ? rest : { ...rest, [view.id]: on };
}
