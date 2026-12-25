// チャットの店（ChatStores）と、chat が使う店の組 ChatStoreDeps（自分の店・下の機能の店・土台の API・上の機能の API）。createChat が組み、chat.api.store で上の機能に出す
import type { DatabaseSync } from "node:sqlite";
import type { Notify } from "@/foundation/core/db/common";
import type { Kernel } from "@/foundation/core/kernel";
import type { ProjectAiDefaultsStore } from "@/features/ai/core/index";
import type { GroupStore } from "@/features/groups/core/index";
import type { ProjectStore } from "@/features/projects/core/index";
import type { TrashStore } from "@/features/trash/core/index";
import { createAgentSessionStore } from "./db/agentSessions";
import { createChatStore } from "./db/chats";
import { createCleanupHealthStore } from "./db/cleanupHealth";
import { purgeEventBatch } from "./db/purgeEvents";
import { readSubagentEvents } from "./db/subagentEvents";
import { createEventStore } from "./db/events";
import { createLogRevisions } from "./db/logRevisions";
import { createOutboxStore } from "./db/outbox";
import { createRestoredSessionStore } from "./db/restoredSessions";
import { createReturnedDraftStore } from "./db/returnedDrafts";
import { createSessionSourceStore } from "./db/sessionSources";
import { createWorkflowEvents } from "./db/workflowEvents";
import type { ChatTaskOf } from "./ports";
import { createSessionUse, type SessionHolders } from "./sessions/sessionUse";

/**
 * チャットの表の店（チャット・記録・送信待ち・Kickoff が作ったセッション・記録を変えた知らせ）。
 * holders: chat の表のほかで AI の会話の ID を持つ所（会話を使っているかの判定に足す）。
 * taskOf: チャットに添えるタスクを決める関数（tasks が登録したもの。読まれたときに引く）。taskFailed: それが失敗したとき
 */
export function createChatStores(
  db: DatabaseSync,
  onChange: Notify,
  settings: Pick<Kernel["settings"], "get">,
  holders: SessionHolders,
  taskOf?: () => ChatTaskOf | null,
  taskFailed?: (err: unknown) => void,
) {
  /** 記録を足す以外の形で変えた知らせ（巻き戻し・セッションの付け替え・チャットの削除。コアの索引の覚えを捨てる合図） */
  const logRevisions = createLogRevisions();
  const chats = createChatStore(db, onChange, logRevisions, settings.get, taskOf, taskFailed);
  const stores = {
    chats,
    events: {
      ...createEventStore(db, onChange, chats.get, logRevisions),
      ...createWorkflowEvents(db, onChange, chats.get, logRevisions),
      forSubagents: (chatId: number) => readSubagentEvents(db, chatId),
      /** 完全に消すチャットの記録を 1 回分だけ消す（まだ残っていそうなら true） */
      purgeBatch: (chatId: number) => purgeEventBatch(db, chatId),
    },
    outbox: createOutboxStore(db),
    returnedDrafts: createReturnedDraftStore(db, onChange),
    /** Kickoff が作ったセッション（Claude Code の会話記録）の覚え（使われなくなったらゴミ箱へ） */
    agentSessions: createAgentSessionStore(db),
    sessionSources: createSessionSourceStore(db),
    restoredSessions: createRestoredSessionStore(db),
    cleanupHealth: createCleanupHealthStore(db),
    // AI の会話を使っているかの判定（会話を消す所は、どれもこれで確かめる）
    sessionUse: createSessionUse(db, holders),
    logRevisions,
  };
  return stores;
}

export type ChatStores = ReturnType<typeof createChatStores>;

/** 定型文に足す関数（snippets の店。chat より上の機能なので形だけで受ける） */
interface ChatSnippets {
  create(input: { scope: { all_projects: boolean; project_ids: number[]; project_group_ids: number[] }; label: string | null; text: string }): { id: number };
}

/**
 * chat が使う店の組: 自分の表の店（ChatStores）と、組み立てが渡す下の機能の店（projects・groups・trash の api の店・ai の既定）・土台の API（DB・設定）・
 * 上の機能の API（snippets）。受ける所は丸ごと受けず、使う店だけを Pick<ChatStoreDeps, …> で受ける
 */
export interface ChatStoreDeps extends ChatStores {
  db: DatabaseSync;
  settings: Kernel["settings"];
  projects: ProjectStore;
  groups: GroupStore;
  trash: TrashStore;
  snippets: ChatSnippets;
  /** プロジェクトの AI ごとのチャットの既定（ai の店。選択を決めるときに読む） */
  aiDefaults: ProjectAiDefaultsStore;
}

// 会話を写す・別の会話に乗り換えるときに使う店（写し元の覚えと、使っているかの判定。continuation.ts・sessionSwitch.ts）
export type SessionCopyStores = "db" | "sessionUse" | "sessionSources" | "agentSessions";
