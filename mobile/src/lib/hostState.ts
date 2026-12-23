// 1 つの本体の一覧の様子（プロジェクト・チャット・回答待ち・ワークツリーの PR の知らせ）。つながったときに読み、本体の知らせでその場で直す。純粋な関数でテストする
import type { Approval } from "@shared/chat/approvalTypes";
import type { Chat } from "@shared/chat/types";
import type { WorktreePrNotice } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { sidebarOrder } from "@shared/projects/order";
import type { BusEvent } from "@shared/foundation/contract";
import { agentStateOf, boardColumnOf } from "@shared/chat/state";
import { byUrgency } from "@shared/chatList/urgency";
import type { AgentState } from "@shared/chat/types";

export interface HostState {
  projects: Project[];
  chats: Chat[];
  approvals: Approval[];
  /** ワークツリーの PR の知らせ（マージされた・閉じられた。印と片付けのボトムシート） */
  prNotices: WorktreePrNotice[];
}

export const emptyHostState: HostState = { projects: [], chats: [], approvals: [], prNotices: [] };

const upsert = <T extends { id: number | string }>(list: readonly T[], item: T): T[] => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
};

/** 本体の知らせを当てる（関係のない知らせなら同じものを返す） */
export function applyHostEvent(state: HostState, e: BusEvent): HostState {
  switch (e.type) {
    case "chat":
      return { ...state, chats: upsert(state.chats, e.chat) };
    case "chat_deleted":
      return { ...state, chats: state.chats.filter((c) => c.id !== e.id), approvals: state.approvals.filter((a) => a.chat_id !== e.id) };
    case "project":
      return { ...state, projects: upsert(state.projects, e.project) };
    case "project_deleted":
      return { ...state, projects: state.projects.filter((p) => p.id !== e.id), chats: state.chats.filter((c) => c.project_id !== e.id) };
    case "approval":
      return { ...state, approvals: upsert(state.approvals, e.approval) };
    case "approval_resolved":
      return { ...state, approvals: state.approvals.filter((a) => a.id !== e.id) };
    // そのプロジェクトの分を丸ごと入れ替える
    case "worktree_prs":
      return { ...state, prNotices: [...state.prNotices.filter((n) => n.project_id !== e.project_id), ...e.notices] };
    default:
      return state;
  }
}

/** 一覧の 1 行（アーカイブ・子チャット・ノートのチャットは出さない。ボードと同じ急ぐ順（作業中 → 回答待ち → 未読 → 既読 → 失敗。失敗は手当てするまで点と文字で残す）→ 最後に動いた順） */
export interface ChatRow {
  chat: Chat;
  state: AgentState;
}

/**
 * プロジェクトごとのチャットの一覧。並びはパソコンのサイドバーと同じ sidebarOrder（共通がいつも先頭・そのあと固定・並べ替えた順）。
 * チャットのないプロジェクトも節を出す（共通も、空でも出す）。アーカイブしたプロジェクトは出さない
 */
export function chatSections(state: Pick<HostState, "projects" | "chats" | "approvals">): { project: Project; rows: ChatRow[] }[] {
  const pending = new Set(state.approvals.map((a) => a.chat_id));
  return sidebarOrder(state.projects, EMPTY_GROUP_LAYOUT).map((project) => ({
    project,
    rows: state.chats
      .filter((c) => c.project_id === project.id && c.archived_at === null && c.parent_chat_id === null && c.note_path === null)
      .map((chat) => ({ chat, state: agentStateOf(chat, pending.has(chat.id)) }))
      .sort((a, b) => byUrgency(boardColumnOf(a.state), boardColumnOf(b.state)) || b.chat.active_at.localeCompare(a.chat.active_at)),
  }));
}

/** 一覧のいちばん上の「新しいチャット」の作成先: 共通（並びの先頭）。共通がなければ並びの先頭のプロジェクト、どれもなければ null（ボタンを出さない） */
export const newChatTarget = (projects: readonly Project[]): number | null => sidebarOrder(projects, EMPTY_GROUP_LAYOUT)[0]?.id ?? null;

/** そのチャットの作業場所（ワークツリー）の PR の知らせ（本体のチャット・知らせがなければ null） */
export function prNoticeOf(notices: readonly WorktreePrNotice[], chat: Pick<Chat, "project_id" | "worktree_path">): WorktreePrNotice | null {
  if (chat.worktree_path === null) return null;
  return notices.find((n) => n.project_id === chat.project_id && n.worktree === chat.worktree_path) ?? null;
}
