// 取りやめた予約の文を画面へ戻すか・新しいチャットが空のまま残るかを決める（新しいチャットの画面から送ったもの。タスクから始めたものは tasks が戻す）
import { chatOptionsOf } from "@shared/ai/chatOptions";
import type { Outbox } from "@shared/chat/outbox";
import type { ReservedRow } from "@shared/chat/reservation";
import type { ReturnedNewChat } from "@shared/chat/returnedDraft";
import type { Chat } from "@shared/chat/types";
import type { ReservedGone } from "@/features/chat/core/run/machine/types";
import type { ChatStoreDeps } from "@/features/chat/core/stores";

/** 始める前に取りやめた新しいチャットに、もう何も残らないか（送信待ちも、自分の発言もない。待つ間に別の指示を足していたら残す）。box は予約を外したあとの箱 */
export function leavesEmptyChat(events: Pick<ChatStoreDeps["events"], "exists">, chatId: number, { item, why, moved }: ReservedGone, box: Outbox): boolean {
  return why === "cancelled" && item.move.new_chat && !moved && box.now.length + box.later.length === 0 && !events.exists(chatId, { type: "user" });
}

/** 新しいチャットの画面へ戻す内容。待つ間にチャットの名前・グループ・固定・つなぐタスクを変えていたら、変えたあとの値で戻す */
function newChatOf(chat: Chat, { move: { to, from_draft } }: ReservedRow): ReturnedNewChat {
  const github = chat.github_repo !== null && chat.github_number !== null && chat.github_kind !== null ? { repo: chat.github_repo, number: chat.github_number, kind: chat.github_kind } : null;
  return {
    from_chat_id: chat.id,
    title: from_draft?.titled ? chat.title : null,
    group_id: chat.group_id,
    pinned: chat.pinned,
    github,
    task: chat.task ? { number: chat.task.number, name: chat.task.name } : null,
    new_worktree: to.kind === "new" && to.branch !== null ? { branch: to.branch, base: to.base } : null,
    worktree_path: to.kind === "existing" ? to.path : null,
    provider: chat.provider,
    options: chatOptionsOf(chat),
    restrictions: { sandbox_enabled: chat.sandbox_enabled, edit_scope_enabled: chat.edit_scope_enabled },
  };
}

/** 戻す文を書く（予約の行を外すのと同じトランザクションで。分けると、間で終了したときに文が消えるか、2 つになる） */
export function returnDraft(store: Pick<ChatStoreDeps, "chats" | "events" | "returnedDrafts">, chatId: number, gone: ReservedGone, box: Outbox): void {
  const { item, why } = gone;
  const chat = store.chats.get(chatId);
  if (!chat || why !== "cancelled" || item.move.from_draft === null) return;
  const toScreen = leavesEmptyChat(store.events, chatId, gone, box);
  const { text, attachments } = item;
  store.returnedDrafts.add({ project_id: chat.project_id, chat_id: toScreen ? null : chatId, body: { text, attachments, new_chat: toScreen ? newChatOf(chat, item) : null } });
}
