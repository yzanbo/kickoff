// 1 つの本体の一覧の様子（プロジェクトとそのグループ・チャット・回答待ち・ワークツリーの PR の知らせ）。つながったときに読み、本体の知らせでその場で直す。純粋な関数でテストする
import type { Approval } from "@shared/chat/approvalTypes";
import type { Chat } from "@shared/chat/types";
import type { WorktreePrNotice } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import { EMPTY_GROUP_LAYOUT, projectSections, slotLabel, type ProjectGroupLayout } from "@shared/projects/groups";
import { isActiveProject, isCommonProject } from "@shared/projects/kinds";
import { sidebarOrder } from "@shared/projects/order";
import type { BusEvent } from "@shared/foundation/contract";
import { agentStateOf, boardColumnOf } from "@shared/chat/state";
import { stateCounts, type StateCounts } from "@shared/chat/stateCounts";
import { byUrgency } from "@shared/chatList/urgency";
import type { AgentState } from "@shared/chat/types";

export interface HostState {
  projects: Project[];
  /** プロジェクトのグループの並び（グループのない本体では空） */
  groupLayout: ProjectGroupLayout;
  chats: Chat[];
  approvals: Approval[];
  /** ワークツリーの PR の知らせ（マージされた・閉じられた。印と片付けのボトムシート） */
  prNotices: WorktreePrNotice[];
}

export const emptyHostState: HostState = { projects: [], groupLayout: EMPTY_GROUP_LAYOUT, chats: [], approvals: [], prNotices: [] };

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
    case "project_groups":
      return { ...state, groupLayout: e.layout };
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

/** 一覧に出すグループの見出し */
export interface GroupHead {
  /** グループの ID（null は No Project Group） */
  id: number | null;
  label: string;
  open: boolean;
  /** 中のプロジェクトの数 */
  projects: number;
  /** 中の一覧に出すチャットの、状態ごとの数（閉じた見出しに出す） */
  counts: StateCounts;
}

/** 一覧の節 1 つ。group はこの節の上に出す見出し（グループの最初の節だけ）、project が null なら見出しだけの節（閉じたグループ） */
export interface ChatSection {
  key: string;
  group: GroupHead | null;
  project: Project | null;
  rows: ChatRow[];
}

/**
 * プロジェクトごとのチャットの一覧。並びは、パソコンのサイドバーの並び順を「手動」にしたときと同じ（共通がいつも先頭・そのあとグループの順に、中は固定 → 並べ替えた順。「最近順」はスマホにはない）。
 * チャットのないプロジェクトも節を出す（共通も、空でも出す）。アーカイブしたプロジェクトと、プロジェクトのないグループは出さない。
 * closed は閉じたグループの ID（グループが 1 つもなければ見出しを出さないので、読まない）
 */
export function chatSections(state: Pick<HostState, "projects" | "groupLayout" | "chats" | "approvals">, closed: readonly (number | null)[] = []): ChatSection[] {
  const pending = new Set(state.approvals.map((a) => a.chat_id));
  const sectionOf = (project: Project, group: GroupHead | null = null): ChatSection => ({
    key: `p${project.id}`,
    group,
    project,
    rows: state.chats
      .filter((c) => c.project_id === project.id && c.archived_at === null && c.parent_chat_id === null && c.note_path === null)
      .map((chat) => ({ chat, state: agentStateOf(chat, pending.has(chat.id)) }))
      .sort((a, b) => byUrgency(boardColumnOf(a.state), boardColumnOf(b.state)) || b.chat.active_at.localeCompare(a.chat.active_at)),
  });
  const common = state.projects.filter((p) => isActiveProject(p) && isCommonProject(p)).map((p) => sectionOf(p));
  const grouped = projectSections(state.projects, state.groupLayout).flatMap(({ slot, projects }) => {
    if (projects.length === 0) return [];
    const inside = projects.map((p) => sectionOf(p));
    if (state.groupLayout.groups.length === 0) return inside;
    const id = slot?.id ?? null;
    const counts = stateCounts(
      inside.flatMap((s) => s.rows.map((r) => r.chat)),
      pending,
    );
    const head: GroupHead = { id, label: slotLabel(slot), open: !closed.includes(id), projects: projects.length, counts };
    return head.open ? inside.map((s, i) => (i === 0 ? { ...s, group: head } : s)) : [{ key: `g${id ?? "none"}`, group: head, project: null, rows: [] }];
  });
  return [...common, ...grouped];
}

/** 一覧のいちばん上の「新しいチャット」の作成先: 共通（並びの先頭）。共通がなければ並びの先頭のプロジェクト、どれもなければ null（ボタンを出さない） */
export const newChatTarget = (state: Pick<HostState, "projects" | "groupLayout">): number | null => sidebarOrder(state.projects, state.groupLayout)[0]?.id ?? null;

/** そのチャットの作業場所（ワークツリー）の PR の知らせ（本体のチャット・知らせがなければ null） */
export function prNoticeOf(notices: readonly WorktreePrNotice[], chat: Pick<Chat, "project_id" | "worktree_path">): WorktreePrNotice | null {
  if (chat.worktree_path === null) return null;
  return notices.find((n) => n.project_id === chat.project_id && n.worktree === chat.worktree_path) ?? null;
}
