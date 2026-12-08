// 要対応のチャットを、状態順（プロジェクトをまたいで急ぐもの順）・プロジェクト別に並べる（要対応の表示の並べ方）
import type { Approval } from "@shared/chat/approvalTypes";
import { needsAttention } from "@shared/chat/state";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { Project } from "@shared/projects/types";
import type { AgentState, Chat } from "@shared/chat/types";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import { inStateOrder } from "@shared/chat/stateOrder";

/** 見出しの順（全体の並び STATE_ORDER）: 回答待ち（承認・質問で AI が止まっている）→ 未読 → 失敗（どれも要対応 = needsAttention。失敗は手当てするまで入る） */
const INBOX_STATES = inStateOrder<AgentState>(["needs_input", "unread", "failed"]);
type InboxState = (typeof INBOX_STATES)[number];

export interface InboxSection {
  state: InboxState;
  chats: Chat[];
}

const isInboxState = (state: AgentState): state is InboxState => needsAttention(state);

/**
 * 待ち始めた時刻: 回答待ちは、いちばん古い依頼が届いた時刻（なければ最後に動いた時刻）、ほかは最後に動いた時刻（結果が届いた時刻）
 */
export function waitingSince(chat: Chat, state: AgentState, approvals: readonly Pick<Approval, "chat_id" | "created_at">[]): string {
  if (state !== "needs_input") return chat.active_at;
  const times = approvals.filter((a) => a.chat_id === chat.id).map((a) => a.created_at);
  return times.length ? times.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) : chat.active_at;
}

/**
 * 要対応のチャット（アーカイブしたものは除く）を状態順の見出しに分け、見出しの中は待っている時間の長い順（待ち始めた時刻の古いものが上）に並べる。
 * 空の見出しは返さない
 */
export function inboxSections(
  chats: readonly Chat[],
  stateOf: (chat: Chat) => AgentState,
  since: (chat: Chat, state: AgentState) => string,
): InboxSection[] {
  const byState = new Map<InboxState, { chat: Chat; at: number }[]>();
  for (const chat of chats) {
    if (chat.archived_at) continue;
    const state = stateOf(chat);
    if (!isInboxState(state)) continue;
    const list = byState.get(state) ?? [];
    list.push({ chat, at: Date.parse(since(chat, state)) });
    byState.set(state, list);
  }
  return INBOX_STATES.flatMap((state) => {
    const list = byState.get(state);
    return list ? [{ state, chats: list.sort((a, b) => a.at - b.at || a.chat.id - b.chat.id).map((x) => x.chat) }] : [];
  });
}

export interface InboxProjectSection<P> {
  project: P;
  chats: Chat[];
}

/**
 * 要対応のチャットを、プロジェクト別の見出しに分ける（要対応の表示の「上にまとめる × プロジェクト別」）。見出しはサイドバーのプロジェクトの並び（projects の順）、
 * 見出しの中は状態順（inboxSections と同じく回答待ち → 未読 → 失敗、その中は待っている時間の長い順）。待っているチャットのないプロジェクトは返さない
 */
export function inboxByProject<P extends { id: number }>(
  projects: readonly P[],
  chatsOf: (projectId: number) => readonly Chat[],
  stateOf: (chat: Chat) => AgentState,
  since: (chat: Chat, state: AgentState) => string,
): InboxProjectSection<P>[] {
  return projects.flatMap((project) => {
    const chats = inboxSections(chatsOf(project.id), stateOf, since).flatMap((s) => s.chats);
    return chats.length ? [{ project, chats }] : [];
  });
}

const ZERO = EMPTY_STATE_COUNTS;

/** 要対応の見出しを、まとまりの木（BucketTree）の形にする（開閉は状態ごと `waiting:<状態>`・プロジェクトごと `waiting:project:<ID>` に覚える） */
export function inboxBuckets(sections: readonly InboxSection[], byProject: readonly InboxProjectSection<Project>[]) {
  return [
    ...sections.map((s) => ({ key: `waiting:${s.state}`, kind: "status" as const, label: STATE_LOOKS[s.state].label, state: s.state, chats: s.chats, drafts: [], counts: ZERO })),
    ...byProject.map((s) => ({ key: `waiting:project:${s.project.id}`, kind: "project" as const, label: s.project.name, project: s.project, chats: s.chats, drafts: [], counts: ZERO })),
  ];
}
