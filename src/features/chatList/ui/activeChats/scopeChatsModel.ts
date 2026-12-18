// 見出しの組と、組の下の一覧の計算（純粋）: 押したときに次にどうするか・タブの状態・空の文・縮めたときの合計
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { StateCounts } from "@shared/chat/stateCounts";
import { ACTIVE_URGENCY } from "@shared/chatList/urgency";
import type { ActiveScope } from "@shared/chatList/activeChats";
import { ACTIVE_CHAT_STATES, bucketCountsLabel, type ActiveChatState } from "./activeChatsView";

/** 状態のタブ（all = 全部。並びは 全部 → 状態の全体の順） */
export type ScopeTab = "all" | ActiveChatState;
export const SCOPE_TABS: readonly ScopeTab[] = ["all", ...ACTIVE_CHAT_STATES];

export const scopeTabLabel = (tab: ScopeTab): string => (tab === "all" ? "全部" : COLUMN_LOOKS[tab].label);

/** 開いている一覧: 開いた組（位置の基準。一覧が開いている間は数がなくても描き続ける）・いまの範囲（一覧の中で替えられる）・選んだタブ */
export interface ScopeChatsOpen {
  group: ActiveScope;
  scope: ActiveScope;
  tab: ScopeTab;
}

/**
 * 組のチップ（tab = その状態）・組の名前（tab = all）を押したときの次の一覧（null = 閉じる）。
 * 閉じているか、ほかの組から開いているなら、その組の範囲とそのタブで開く。同じ組なら、範囲とタブがどちらもすでに同じときだけ閉じ、
 * ほかは範囲をその組に戻してタブを替える（開いたまま。一覧の中で範囲を替えたあとでも、押した組の範囲に戻す）
 */
export function pressScopeGroup(current: ScopeChatsOpen | null, group: ActiveScope, tab: ScopeTab): ScopeChatsOpen | null {
  if (current && current.group === group && current.scope === group && current.tab === tab) return null;
  return { group, scope: group, tab };
}

/** タブで出す状態の集まり（中身を決める activeChatsView に渡す。⌘⇧A のピルと同じ形） */
export const tabStates = (tab: ScopeTab): ReadonlySet<ActiveChatState> => new Set(tab === "all" ? ACTIVE_CHAT_STATES : [tab]);

/** 作業中・回答待ち・未読・失敗の合計 */
export const totalCount = (counts: StateCounts): number => ACTIVE_CHAT_STATES.reduce((sum, s) => sum + counts[s], 0);

/** タブに添える数 */
export const tabCount = (counts: StateCounts, tab: ScopeTab): number => (tab === "all" ? totalCount(counts) : counts[tab]);

/** いちばん急ぐ状態（数のあるもののうち、ボードの列の急ぐ順で最初。縮めたときの合計の色。数がなければ null） */
export function urgentState(counts: StateCounts): ActiveChatState | null {
  return ACTIVE_URGENCY.find((s) => counts[s] > 0) ?? null;
}

const SCOPE_PLACES: Record<ActiveScope, string> = { project: "このプロジェクト", all: "すべてのプロジェクト" };

/** 組の下の一覧に並べるチャットがないときの文（「このプロジェクトに未読のチャットはありません」） */
export function scopeEmptyText(scope: ActiveScope, tab: ScopeTab): string {
  const states = tab === "all" ? "作業中・回答待ち・未読・失敗" : scopeTabLabel(tab);
  return `${SCOPE_PLACES[scope]}に${states}のチャットはありません`;
}

/** 組の名前と数の内訳（縮めたときの説明と読み上げ。「このプロジェクト（作業中 2・未読 3）」） */
export function scopeSummary(scope: ActiveScope, counts: StateCounts): string {
  const detail = bucketCountsLabel(counts);
  return `${SCOPE_PLACES[scope]}（${detail || "なし"}）`;
}
