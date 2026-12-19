// 状態ごとの一覧（作業中・回答待ち・未読・失敗のチャット）の中身の決め方（純粋）: 状態ごとの数と、選んだ状態のチャットのまとまり。
// ⌘⇧A（activeChatGroups）が呼ぶ。描くのは ActiveChatsList
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import { COUNTED_COLUMNS, countedColumnOf, stateCounts, type ApprovalIndex, type CountedColumn, type StateCounts } from "@shared/chat/stateCounts";
import type { ActiveChatsGrouping } from "@shared/chatList/activeChats";
import { bucketChats, type BucketBy, type ChatBucket } from "@/features/chatList/ui/buckets";

/** 一覧に並べる状態（作業中・回答待ち・未読・失敗。並びは全体の順） */
export type ActiveChatState = CountedColumn;
export const ACTIVE_CHAT_STATES = COUNTED_COLUMNS;

export interface ActiveChatsViewInput {
  /** 並べてよいチャット（範囲・文字で絞ったもの。既読とアーカイブ済みは中で除く） */
  chats: readonly Chat[];
  /**
   * 出しているプロジェクトの並び（プロジェクト別・タスク別のまとまりをこの順に並べる。プロジェクト別では、ここにないプロジェクトのチャットは出ない）。
   * 1 つだけなら「1 つのプロジェクトだけを出している」とみなす（⌘⇧A でプロジェクトを選んでいるときは、そのプロジェクトだけを渡す）
   */
  projects: readonly Project[];
  /** 選んだ状態（⌘⇧A のピル・見出しの一覧のタブ） */
  states: ReadonlySet<ActiveChatState>;
  /** 覚えているまとめ方（1 つのプロジェクトだけのときのプロジェクト別は、中で「まとめない」にする） */
  grouping: ActiveChatsGrouping;
  pending: ApprovalIndex;
}

export interface ActiveChatsView {
  /** 状態ごとの数（選んだ状態に関係なく、渡したチャットのすべて） */
  counts: StateCounts;
  /** 選んだ状態のチャットのまとまり（チャットのないまとまりは出さない。中は最近動いた順） */
  sections: ChatBucket[];
  /** 実際に並べたまとめ方（切り替えはこの値を選んだ見た目にする） */
  grouping: ActiveChatsGrouping;
  /**
   * いくつかのプロジェクトを出しているか。偽なら、まとめ方の「プロジェクト別」を押せなくし、行とタスクの枠にプロジェクト名を出さない
   * （置き方ごとに範囲の値で決めず、ここだけで決める）
   */
  multiProject: boolean;
}

const BUCKET_BY: Record<ActiveChatsGrouping, readonly BucketBy[]> = { none: [], project: ["project"], task: ["task"] };

/**
 * 実際に並べるまとめ方: 1 つのプロジェクトだけを出しているときは、プロジェクトで分けても見出しが 1 つ増えるだけなので「まとめない」で並べる
 * （覚えた値は変えない。切り替えはこの値を選んだ見た目にする）
 */
export const effectiveGrouping = (grouping: ActiveChatsGrouping, singleProject: boolean): ActiveChatsGrouping => (grouping === "project" && singleProject ? "none" : grouping);

/**
 * 状態ごとの数と、選んだ状態のチャットのまとまり。既読とアーカイブ済みは先に除く（bucketChats の columns は状態で分けるときしか効かないため）。
 * まとめない = 見出しのないまとまり 1 つ（状態が混ざっても並べ替えず、最近動いた順）/ プロジェクト別 = プロジェクトの見出しの下（状態の見出しは付けない）/
 * タスク別 = タスクの枠（プロジェクト → タスクの流れの順 → 「タスクなし」。Chat.task だけで分け、チャットのないタスクは出さない）
 */
export function activeChatsView({ chats, projects, states, grouping, pending }: ActiveChatsViewInput): ActiveChatsView {
  const active: Chat[] = [];
  const shown: Chat[] = [];
  for (const chat of chats) {
    const column = countedColumnOf(chat, pending);
    if (!column) continue;
    active.push(chat);
    if (states.has(column)) shown.push(chat);
  }
  const multiProject = projects.length > 1;
  const shownGrouping = effectiveGrouping(grouping, !multiProject);
  const sections = bucketChats(shown, { pending, by: BUCKET_BY[shownGrouping], projects, archived: "drop" }).filter((b) => b.chats.length > 0);
  return { counts: stateCounts(active, pending), sections, grouping: shownGrouping, multiProject };
}

/**
 * まとめ方の切り替えを押したときに覚える値（null = 書き換えない）。押した項目が実際に並べている形と同じなら書き換えない
 * （Segmented は選んでいる項目を押しても onChange を呼ぶ。1 つのプロジェクトだけのときに「まとめない」を押しただけで、覚えた「プロジェクト別」が消えないように）
 */
export function groupingAfterPress(stored: ActiveChatsGrouping, pressed: ActiveChatsGrouping, multiProject: boolean): ActiveChatsGrouping | null {
  return pressed === effectiveGrouping(stored, !multiProject) ? null : pressed;
}

/** 状態ごとの数の文（「作業中 1・未読 3」。並びは渡した順 = 状態の急ぐ順） */
export const stateCountsLabel = (groups: readonly { label: string; count: number }[]) => groups.map((g) => `${g.label} ${g.count}`).join("・");

/** まとまりの状態ごとの数の文（0 の状態は出さない。プロジェクト別の見出しの右） */
export const bucketCountsLabel = (counts: StateCounts): string =>
  stateCountsLabel(ACTIVE_CHAT_STATES.filter((s) => counts[s] > 0).map((s) => ({ label: COLUMN_LOOKS[s].label, count: counts[s] })));

/** 未読だけを選んでいるか（下に「N 件を既読にする」を出す。⌘⇧A の状態の集まりは下書きも含むので、下書きを選んでいれば偽） */
export const onlyUnread = (states: ReadonlySet<string>): boolean => states.size === 1 && states.has("unread");
