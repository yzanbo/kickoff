import type { Chat } from "@shared/chat/types";
import { open } from "@/foundation/ui/navigation/open";
import { markTargetsSeen, openChat, useListedSeenPlan, type BulkSeenPlan } from "@/features/chat/ui";
import type { ChatBucket } from "@/features/chatList/ui/buckets";
import { onlyUnread, type ActiveChatState } from "./activeChatsView";

/** 状態ごとの一覧の中身と操作（置き方が作って ActiveChatsList に渡す） */
export interface ActiveChatsListState {
  /** 並べた順のチャット（まとまりの順 → まとまりの中の順。置き方が ↑↓ でたどる並びを作る） */
  chats: Chat[];
  /** 未読だけを選んでいるときの、並んでいる未読を既読にする計画（ほかは null） */
  seenPlan: BulkSeenPlan | null;
  /** 行を押したとき: 一覧を閉じてからチャットを開く（子チャットは設定の開き方） */
  openRow(chat: Chat): void;
  /** タスクのチップを押したとき: 一覧を閉じてからツールパネルのタスクでそのタスクを開く */
  openTask(chat: Chat): void;
  /** 既読にするボタン: 計画のチャットの未読の印を消す（一覧は閉じない。消えたものは並びから抜ける） */
  markSeen(): void;
}

/**
 * 状態ごとの一覧の状態と操作。まとまり（sections）と選んだ状態（states）は置き方が決めて渡す（⌘⇧A = activeChatGroups・見出しの組の下 = activeChatsView）。
 * close は一覧を閉じる関数（開く操作の前に呼ぶ）
 */
export function useActiveChatsList({ sections, states, close }: { sections: readonly ChatBucket[]; states: ReadonlySet<ActiveChatState>; close: () => void }): ActiveChatsListState {
  const chats = sections.flatMap((s) => s.chats);
  const unreadOnly = onlyUnread(states);
  // hook は毎回呼ぶ（未読だけでないときは空で計画を作り、使わない）
  const plan = useListedSeenPlan(unreadOnly ? chats : []);
  const seenPlan = unreadOnly ? plan : null;
  return {
    chats,
    seenPlan,
    openRow(chat) {
      close();
      openChat(chat);
    },
    openTask(chat) {
      if (!chat.task) return;
      close();
      open({ kind: "task", projectId: chat.project_id, number: chat.task.number });
    },
    markSeen() {
      if (seenPlan && seenPlan.targets.length > 0) void markTargetsSeen(seenPlan);
    },
  };
}
