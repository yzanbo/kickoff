// 見出しの組と、組の下の一覧の計算（純粋）: 範囲ごとのチャット・組を出すか・押したときに次にどうするか・タブの状態・空の文・縮めたときの合計
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { StateCounts } from "@shared/chat/stateCounts";
import { ACTIVE_URGENCY } from "@shared/chatList/urgency";
import { ACTIVE_SCOPE_LABELS, type ActiveScope } from "@shared/chatList/activeChats";
import { ACTIVE_CHAT_STATES, bucketCountsLabel, type ActiveChatState } from "./activeChatsView";

/** 状態のタブ（any = 全部。範囲の "all" = すべてのプロジェクト と取り違えないよう別の値にする。並びは 全部 → 状態の全体の順） */
export type ScopeTab = "any" | ActiveChatState;
export const SCOPE_TABS: readonly ScopeTab[] = ["any", ...ACTIVE_CHAT_STATES];

export const scopeTabLabel = (tab: ScopeTab): string => (tab === "any" ? "全部" : COLUMN_LOOKS[tab].label);

/** 見出しの組の 1 つの範囲: 数えて並べるチャットと、出しているプロジェクトの並び（activeChatsView に渡す）と、組の印（null = すべてのプロジェクトの印） */
export interface ScopeSource {
  chats: readonly Chat[];
  projects: readonly Project[];
  mark: Project | null;
}

/**
 * 見出しの組の範囲ごとのチャット（chats は子チャットも含むもの = useChatsWithChildren）。
 * all = サイドバーに出ているプロジェクト（visible）に、いま開いているプロジェクト（しまったもの・グループに合わないものでも）を末尾に足したもの
 * （開いているプロジェクトの数が「すべて」に入らないと、このプロジェクトの数のほうが多く見えるため）。
 * ⌘⇧A の「すべて」（useAllProjectChats）とは、しまったプロジェクトの切り替えが ⌘⇧A だけの明示の操作なので、そろえない。
 * project = 開いているプロジェクトだけ（全プロジェクトの画面では null）
 */
export function scopeSources(chats: readonly Chat[], visible: readonly Project[], project: Project | null): Record<ActiveScope, ScopeSource | null> {
  const projects = !project || visible.some((p) => p.id === project.id) ? visible : [...visible, project];
  return {
    all: { chats: chatsIn(chats, projects), projects, mark: null },
    project: project ? { chats: chatsIn(chats, [project]), projects: [project], mark: project } : null,
  };
}

/** 並びのプロジェクトのチャットだけ */
export function chatsIn(chats: readonly Chat[], projects: readonly Pick<Project, "id">[]): Chat[] {
  const allowed = new Set(projects.map((p) => p.id));
  return chats.filter((chat) => allowed.has(chat.project_id));
}

/** 組を出すか: 数があるときと、その組から開いた一覧が開いている間（数がなくても名前だけ描き続ける。一覧は基準の要素が消えると閉じるため） */
export const showsScopeGroup = (scope: ActiveScope, counts: StateCounts, opened: ScopeChatsOpen | null): boolean => totalCount(counts) > 0 || opened?.group === scope;

/** 開いている一覧: 開いた組（位置の基準。一覧が開いている間は数がなくても描き続ける）・いまの範囲（一覧の中で替えられる）・選んだタブ */
export interface ScopeChatsOpen {
  group: ActiveScope;
  scope: ActiveScope;
  tab: ScopeTab;
}

/**
 * 組のチップ（tab = その状態）・組の名前（tab = any）を押したときの次の一覧（null = 閉じる）。
 * 閉じているか、ほかの組から開いているなら、その組の範囲とそのタブで開く。同じ組なら、範囲とタブがどちらもすでに同じときだけ閉じ、
 * ほかは範囲をその組に戻してタブを替える（開いたまま。一覧の中で範囲を替えたあとでも、押した組の範囲に戻す）
 */
export function pressScopeGroup(current: ScopeChatsOpen | null, group: ActiveScope, tab: ScopeTab): ScopeChatsOpen | null {
  if (current && current.group === group && current.scope === group && current.tab === tab) return null;
  return { group, scope: group, tab };
}

/**
 * 組の中で「開いている」見た目にするタブ（チップ・組の名前の aria-expanded。null = なし）。その組から開いていて、範囲もその組のままのときだけ
 * （一覧の中で範囲を替えたら、組のチップはもう一覧の中身を表さない）
 */
export const pressedTab = (opened: ScopeChatsOpen | null, group: ActiveScope): ScopeTab | null => (opened && opened.group === group && opened.scope === group ? opened.tab : null);

/** タブで出す状態の集まり（中身を決める activeChatsView に渡す。⌘⇧A のピルと同じ形） */
export const tabStates = (tab: ScopeTab): ReadonlySet<ActiveChatState> => new Set(tab === "any" ? ACTIVE_CHAT_STATES : [tab]);

/** 作業中・回答待ち・未読・失敗の合計 */
export const totalCount = (counts: StateCounts): number => ACTIVE_CHAT_STATES.reduce((sum, s) => sum + counts[s], 0);

/** タブに添える数 */
export const tabCount = (counts: StateCounts, tab: ScopeTab): number => (tab === "any" ? totalCount(counts) : counts[tab]);

/** いちばん急ぐ状態（数のあるもののうち、ボードの列の急ぐ順で最初。縮めたときの合計の色。数がなければ null） */
export function urgentState(counts: StateCounts): ActiveChatState | null {
  return ACTIVE_URGENCY.find((s) => counts[s] > 0) ?? null;
}

/** 組の下の一覧に並べるチャットがないときの文（「このプロジェクトに未読のチャットはありません」） */
export function scopeEmptyText(scope: ActiveScope, tab: ScopeTab): string {
  const states = tab === "any" ? "作業中・回答待ち・未読・失敗" : scopeTabLabel(tab);
  return `${ACTIVE_SCOPE_LABELS[scope].place}に${states}のチャットはありません`;
}

/** 組の名前と数の内訳（縮めたときの説明と読み上げ。「このプロジェクト（作業中 2・未読 3）」） */
export function scopeSummary(scope: ActiveScope, counts: StateCounts): string {
  const detail = bucketCountsLabel(counts);
  return `${ACTIVE_SCOPE_LABELS[scope].place}（${detail || "なし"}）`;
}
