// チャットの ToDo の型と、同一項目の判定・セッション状態の補助（循環を避けるため todoListOps・todoList から読む）
import type { TodoStatus } from "@shared/ai/todoStatus";

export interface TodoItem {
  key: string;
  /** この項目を作った・できなかったにした会話の ID（なければ null） */
  sessionId: string | null;
  /** AI が項目に付けた ID（持たない AI は null） */
  itemId: string | null;
  /** やること */
  content: string;
  /** 作業中の言い方（「テストを流しています」など。なければ content） */
  activeForm?: string;
  /** 補足の詳しい説明（行に乗せたときだけ出す） */
  description?: string;
  status: TodoStatus;
  /** 利用者が手で付けた印（できたにする・隠す） */
  manual?: "done" | "hidden";
  /** 付けたときの作業を始めた自分の指示（記録の ID。指示より前なら null）。これまでの ToDo を指示ごとにまとめる */
  promptId: number | null;
  /** 最後に付けた・変えた記録の ID */
  touchedAt: number;
}

/** これまでの ToDo の 1 つのまとまり（同じ指示の作業で付けたもの） */
export interface TodoGroup {
  promptId: number | null;
  items: TodoItem[];
}

/**
 * チャットの ToDo の一覧。
 * items = いまの作業（ピルの分子・分母の数え対象、ただし cancelled は数から外す）/
 * carriedFailed = 前の作業から持ち越したできなかった項目（items と重複させない）/
 * stale = 前の作業から残っている未着手・作業中（failed は入れない）/
 * history = これまでの ToDo（指示ごと。新しい指示が先）
 */
export interface TodoList {
  items: TodoItem[];
  explanation?: string;
  carriedFailed: TodoItem[];
  stale: TodoItem[];
  history: TodoGroup[];
}

export interface InternalTodo extends TodoItem {
  aiStatus: TodoStatus;
  /** 他セッションで完了・取りやめ・手動解決済みのため、待避先からの再持ち越しを抑止する印 */
  carrySuppressed?: true;
}

export interface SessionState {
  sessionId: string | null;
  written: InternalTodo[];
  tasks: Map<string, InternalTodo>;
  pendingCreate: Map<string, { content: string; activeForm?: string; description?: string }>;
  snapshot: InternalTodo[];
  explanation?: string;
  last: "write" | "task" | "snapshot" | null;
  epoch: number;
  /** AI を替えて戻ってきたあと、まだこの会話が一度も ToDo を触っていないか */
  restored: boolean;
  hasPriorList: boolean;
  lastListTurnIndex: number;
  lastListPromptId: number | null;
  lastListEventId: number;
  /** できなかった項目を含む一覧をそのまま残している間の切り目（次の回の一覧が来るまで） */
  heldTurnStart: number | null;
  heldTurnIndex: number;
}

export interface TodoIdentity {
  sessionId: string | null;
  itemId: string | null;
  content: string;
}

export interface CollectorState {
  sessions: Map<string, SessionState>;
  anon: SessionState;
  activeId: string | null;
  nextEpoch: number;
  serial: number;
  turnStart: number | null;
  turnIndex: number;
  turnEnded: boolean;
  results: number[];
  closed: InternalTodo[];
  carriedFailed: InternalTodo[];
}

/** 同じ会話の中の同一項目か（id を持つ AI は id、持たない AI は文） */
export const sameInSession = (a: TodoIdentity, b: TodoIdentity): boolean =>
  a.itemId !== null && b.itemId !== null ? a.itemId === b.itemId : a.content === b.content;

/** 同じ項目か（同じ会話内は id 優先、会話をまたぐときは文） */
export const sameTodo = (a: TodoIdentity, b: TodoIdentity): boolean =>
  a.sessionId !== null && a.sessionId === b.sessionId ? sameInSession(a, b) : a.content === b.content;

export const makeSession = (sessionId: string | null, epoch: number): SessionState => ({
  sessionId,
  written: [],
  tasks: new Map(),
  pendingCreate: new Map(),
  snapshot: [],
  last: null,
  epoch,
  restored: false,
  hasPriorList: false,
  lastListTurnIndex: -1,
  lastListPromptId: null,
  lastListEventId: 0,
  heldTurnStart: null,
  heldTurnIndex: -1,
});

export const liveOf = (s: SessionState): InternalTodo[] =>
  s.last === "task" ? [...s.tasks.values()] : s.last === "snapshot" ? s.snapshot : s.last === "write" ? s.written : [];

export const unusedOf = (s: SessionState): InternalTodo[] => {
  if (s.last === "task") return [...s.written, ...s.snapshot];
  if (s.last === "snapshot") return [...s.written, ...s.tasks.values()];
  if (s.last === "write") return [...s.tasks.values(), ...s.snapshot];
  return [];
};

export const activeSessionOf = (st: CollectorState): SessionState =>
  st.activeId !== null ? st.sessions.get(st.activeId)! : st.anon;

export const toPublicTodo = ({ aiStatus: _ai, carrySuppressed: _cs, ...item }: InternalTodo): TodoItem => item;
