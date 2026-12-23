// ⌘⇧A の一覧の中身の決め方（純粋）: 文字・プロジェクト・状態で絞り込み、下書きと、状態ごとの一覧のまとまり（activeChatsView）と、
// プロジェクトの絞り込みの選択肢・状態ごとの数を作る。描くのは ActiveChatsPalette
import { chatSearchText } from "@shared/chat/chatLabel";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { countedColumnOf, type ApprovalIndex } from "@shared/chat/stateCounts";
import type { ActiveChatsGrouping } from "@shared/chatList/activeChats";
import { ACTIVE_URGENCY } from "@shared/chatList/urgency";
import { inStateOrder } from "@shared/chat/stateOrder";
import { draftTitleOf, type NewChatDraft } from "@/features/composer/ui";
import type { ChatBucket } from "@/features/chatList/ui/buckets";
import { activeChatsView, onlyUnread, type ActiveChatState } from "./activeChatsView";
import type { ProjectFilterOption, ProjectFilterValue } from "./PaletteProjectFilter";

/** ⌘⇧A で並べる状態（全体の並び: 下書き → 作業中 → 回答待ち → 未読 → 失敗） */
export type ActiveState = "draft" | (typeof ACTIVE_URGENCY)[number];
export const ACTIVE_STATES = inStateOrder<ActiveState>(["draft", ...ACTIVE_URGENCY]);

/** 一覧に出す下書き（送る前の新しいチャット。panel はタブのある欄 = chatPanel の PlacedDraft） */
export type ActiveDraft = NewChatDraft & { panel: string };

/** 一覧の 1 行: チャットか、送る前の新しいチャット（下書き）。↑↓ でたどる並びの鍵 */
export type ActiveItem<D extends ActiveDraft = ActiveDraft> = { kind: "chat"; key: string; chat: Chat } | { kind: "draft"; key: string; draft: D };

export interface ActiveChatsInput<D extends ActiveDraft> {
  /** 出せるプロジェクトのチャット（useAllProjectChats。アーカイブしたもの・既読は中で除く） */
  chats: readonly Chat[];
  drafts: readonly D[];
  query: string;
  /** 選べるプロジェクト（サイドバーの並び → 出しているならアーカイブ済み） */
  projects: readonly Project[];
  projectName(id: number): string;
  /** 選んでいるプロジェクト（隠れたら「すべて」に戻す） */
  project: ProjectFilterValue;
  shownStates: ReadonlySet<ActiveState>;
  pending: ApprovalIndex;
  /** 覚えているまとめ方（プロジェクト別でも、1 つのプロジェクトだけを出しているときはまとめない = activeChatsView） */
  grouping: ActiveChatsGrouping;
}

export interface ActiveChatGroups<D extends ActiveDraft> {
  /** 並べる下書き（いちばん上の「下書き」のまとまり。まとめ方によらない） */
  drafts: D[];
  /** 選んだ状態のチャットのまとまり（activeChatsView） */
  sections: ChatBucket[];
  /** ↑↓ で移る平らな並び（下書き → チャット） */
  items: ActiveItem<D>[];
  /** 選んだ状態の数（プロジェクトで絞る前） */
  total: number;
  options: ProjectFilterOption[];
  selected: ProjectFilterValue;
  /** 状態ごとの数（文字・プロジェクトの絞り込みを通ったもの。隠している状態も数える） */
  stateCounts: Record<ActiveState, number>;
  /** 実際に並べるまとめ方（1 つのプロジェクトだけを出しているときはプロジェクト別をまとめないに） */
  grouping: ActiveChatsGrouping;
  /** いくつかのプロジェクトを出しているか（activeChatsView。プロジェクト別を押せるか・行にプロジェクト名を出すか） */
  multiProject: boolean;
  /** 未読のピルだけを選んでいるか（下に「N 件を既読にする」を出す。下書きも選んでいれば偽） */
  unreadOnly: boolean;
}

/**
 * 下書きと、選んだ状態のチャットのまとまり（アーカイブしたもの・既読は除く。まとめ方は activeChatsView）と、↑↓ で移る平らな並び。
 * プロジェクトの絞り込みの選択肢には、ほかの絞り込み（文字・グループ・アーカイブ済みのプロジェクト・状態）を通ったものの数を、
 * 状態の絞り込みの選択肢には、文字・プロジェクトの絞り込みを通ったものの数を添える
 */
export function activeChatGroups<D extends ActiveDraft>({ chats, drafts, query, projects, projectName, project, shownStates, pending, grouping }: ActiveChatsInput<D>): ActiveChatGroups<D> {
  const q = query.trim().toLowerCase();
  const allowed = new Set(projects.map((p) => p.id));
  const inFilter = (projectId: number) => allowed.has(projectId);
  const matches = (title: string, projectId: number) => inFilter(projectId) && (!q || `${title} ${projectName(projectId)}`.toLowerCase().includes(q));
  // 文字で絞ったチャット（タスクのチャットは番号でも、前にプロジェクトの名前を付けた番号（「kickoff 0063」）でも当たる）
  const matched = chats.filter((chat) => matches(chatSearchText(chat, { project: projectName(chat.project_id) }), chat.project_id));
  const allDrafts = drafts.filter((d) => matches(draftTitleOf(d), d.projectId));
  // 選んだ状態のチャット（既読・アーカイブ済みは countedColumnOf が null）
  const shownColumn = (chat: Chat) => {
    const column = countedColumnOf(chat, pending);
    return column !== null && shownStates.has(column);
  };
  const baseChats = matched.filter(shownColumn);
  const baseDrafts = shownStates.has("draft") ? allDrafts : [];
  // プロジェクトごとの数と、選択肢（サイドバーの並び → アーカイブ済み。チャットのあるものと、選んでいるもの）
  const counts = new Map<number, number>();
  for (const id of [...baseChats.map((r) => r.project_id), ...baseDrafts.map((d) => d.projectId)]) counts.set(id, (counts.get(id) ?? 0) + 1);
  // 選んでいたプロジェクトが隠れた（アーカイブ済みを隠した・グループの絞り込みで外れた）ら「すべて」に戻す
  const selected: ProjectFilterValue = project !== "all" && inFilter(project) ? project : "all";
  const options: ProjectFilterOption[] = projects
    .filter((p) => (counts.get(p.id) ?? 0) > 0 || p.id === selected)
    .map((p) => ({ id: p.id, name: p.name, count: counts.get(p.id) ?? 0, archived: Boolean(p.archived_at) }));
  const inProject = (projectId: number) => selected === "all" || projectId === selected;
  const chatStates = new Set(ACTIVE_URGENCY.filter((s): s is ActiveChatState => shownStates.has(s)));
  // プロジェクトを選んでいるときは、そのプロジェクトだけを出しているものとして渡す（プロジェクト別を押せなくし、行にプロジェクト名を出さない）
  const view = activeChatsView({ chats: matched.filter((c) => inProject(c.project_id)), projects: projects.filter((p) => inProject(p.id)), states: chatStates, grouping, pending });
  const stateCounts: Record<ActiveState, number> = { draft: allDrafts.filter((d) => inProject(d.projectId)).length, ...view.counts };
  const shownDrafts = baseDrafts.filter((d) => inProject(d.projectId));
  const items: ActiveItem<D>[] = [
    ...shownDrafts.map((draft): ActiveItem<D> => ({ kind: "draft", key: `draft:${draft.panel}:${draft.key}`, draft })),
    ...view.sections.flatMap((s) => s.chats.map((chat): ActiveItem<D> => ({ kind: "chat", key: `chat:${chat.id}`, chat }))),
  ];
  return { drafts: shownDrafts, sections: view.sections, items, total: baseChats.length + baseDrafts.length, options, selected, stateCounts, grouping: view.grouping, multiProject: view.multiProject, unreadOnly: onlyUnread(shownStates) };
}

/** 一覧に何もないときの文（打った言葉 → 状態を絞った → プロジェクトを選んだ → グループで絞った の順に、空の理由に近いものを出す） */
export function activeChatsEmptyText({ query, allStatesShown, total, selected, groupFiltered }: { query: string; allStatesShown: boolean; total: number; selected: ProjectFilterValue; groupFiltered: boolean }): string {
  if (query.trim()) return "見つかりません";
  if (!allStatesShown && total === 0) return "選んだ状態のチャットはありません（上の行で状態を足せます）";
  if (selected !== "all") return "このプロジェクトに作業中・待ちのチャットはありません";
  if (groupFiltered) return "グループで絞り込んだプロジェクトに、作業中・待ちのチャットはありません";
  return "作業中・待ちのチャットはありません";
}
