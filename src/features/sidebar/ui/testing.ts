// サイドバーの見え方の組（表のテスト・snap-all・e2e が同じ組を使う。テストからだけ使う。snap-all・e2e は画面のページで開発の Vite から import する）。
// 値の一覧は保存の宣言（viewFields.ts の VIEW_SETTINGS が指す、各機能の storage.ts）から作る: choice は choices、flag は [false, true]。
// メニューの並び（VIEW_FIELDS の choices）は画面の順なので使わない（同じ値の集まりかは viewFields.test.ts が見る）
import type { Setting } from "@/foundation/ui/storage";
import { crossed, distinctCombos, eachOneChanged, namedCombo, BASE_COMBO, type Combo, type ValueTable } from "@shared/foundation/testing/combos";
import { DEFAULT_SIDEBAR_VIEWS } from "./initialViews";
import { parseSidebarViewState, sameSidebarViewState, VIEW_KEYS, VIEW_SETTINGS, type SidebarViewState, type ViewKey } from "./viewFields";

type Value = string | boolean;

/** 宣言の選べる値（choice は choices、flag は [false, true]） */
function declaredValues(setting: Setting<Value>): readonly Value[] {
  if ("choices" in setting) return (setting as { choices: readonly string[] }).choices;
  if (typeof setting.initial === "boolean") return [false, true];
  throw new Error(`選べる値の分からない設定です: ${setting.key}`);
}

/** 項目ごとの選べる値（宣言の順。項目の順は VIEW_KEYS） */
export function sidebarViewValues(): ValueTable<SidebarViewState> {
  return Object.fromEntries(VIEW_KEYS.map((k) => [k, declaredValues(VIEW_SETTINGS[k] as Setting<Value>)])) as unknown as ValueTable<SidebarViewState>;
}

/** 項目ごとに、行の並びに効くか（order）見た目だけか（look）。項目を足すと、ここに書くまで型の検査で落ちる */
export const SIDEBAR_VIEW_EFFECTS = {
  layout: "order",
  projectOrder: "order",
  projectCompact: "look",
  showArchivedProjects: "order",
  grouping: "order",
  chatOrder: "order",
  chatCompact: "look",
  showArchivedChats: "order",
  waitingOn: "order",
  waitingScope: "order",
  waitingOrder: "order",
} as const satisfies Record<ViewKey, "order" | "look">;

/** 並びに効く項目 */
export const SIDEBAR_ORDER_KEYS = VIEW_KEYS.filter((k) => SIDEBAR_VIEW_EFFECTS[k] === "order");

/** 初めのビュー「標準」の見え方（組の基準） */
export function standardSidebarView(): SidebarViewState {
  const state = parseSidebarViewState(DEFAULT_SIDEBAR_VIEWS[0]?.state);
  if (!state) throw new Error("初めのビュー「標準」が読めません");
  return state;
}

/** 効き合う組（項目の名前だけ。基準の上で掛け合わせる） */
export const SIDEBAR_CROSSED_KEYS: readonly (readonly ViewKey[])[] = [
  ["grouping", "chatOrder"],
  ["waitingScope", "waitingOrder", "layout"],
];

/**
 * 直しの履歴で壊れた組（項目と値の名前だけ。基準「標準」は要対応がオン・一覧の上に）。
 * 縦並び × 要対応 × しまったプロジェクトの見出し・要対応「プロジェクト内」× 手動の並び・タスク別 × 要対応と固定（固定は決まったデータ）・
 * 共通の枠が 0 件（決まったデータに共通のチャットはない。縦並びで共通のページを出す）
 */
export const SIDEBAR_BROKEN_VIEWS: readonly Partial<SidebarViewState>[] = [
  { layout: "stack", showArchivedProjects: true },
  { waitingScope: "project", chatOrder: "manual" },
  { grouping: "task" },
  { layout: "stack", waitingOn: false },
];

/** snap-all・比べる本の組: 基準・1 項目ずつ変えた組・効き合う組・壊れた組（効かない項目を変えただけの組は除く。前に出た組を残す） */
export function sidebarViewCombos(): Combo<SidebarViewState>[] {
  const table = sidebarViewValues();
  const base = standardSidebarView();
  const combos = [
    { name: BASE_COMBO, state: base },
    ...eachOneChanged(table, base),
    ...SIDEBAR_CROSSED_KEYS.flatMap((keys) => crossed(table, base, keys)),
    ...SIDEBAR_BROKEN_VIEWS.map((patch) => namedCombo(table, base, patch)),
  ];
  return distinctCombos(combos, sameSidebarViewState);
}

/** 並びに効く項目のすべての組（不変条件のテスト。効かない項目を変えただけの組は除く。見た目だけの項目は基準のまま） */
export function sidebarOrderCombos(): Combo<SidebarViewState>[] {
  return distinctCombos(crossed(sidebarViewValues(), standardSidebarView(), SIDEBAR_ORDER_KEYS), sameSidebarViewState);
}
