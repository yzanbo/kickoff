// 取りやめた予約の文を画面へ戻すか・新しいチャットが空のまま残るかを決める。新しいチャットの画面から送ったものは、文と選んだ内容を戻す。
// タスクなどから始めたものは、それを始めた機能が戻すので、待つ間に入力欄へ書きかけた文だけを画面に救ってもらう（書きかけは画面が持つので、あるかはここでは分からない）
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
function newChatOf(chat: Chat, { move: { to, from_draft, renamed } }: ReservedRow, leftovers: string[]): ReturnedNewChat {
  const github = chat.github_repo !== null && chat.github_number !== null && chat.github_kind !== null ? { repo: chat.github_repo, number: chat.github_number, kind: chat.github_kind } : null;
  const whole = from_draft !== null;
  return {
    from_chat_id: chat.id,
    title: from_draft?.titled || renamed ? chat.title : null,
    group_id: chat.group_id,
    pinned: chat.pinned,
    github: whole ? github : null,
    task: whole && chat.task ? { number: chat.task.number, name: chat.task.name } : null,
    new_worktree: whole && to.kind === "new" && to.branch !== null ? { branch: to.branch, base: to.base } : null,
    worktree_path: whole && to.kind === "existing" ? to.path : null,
    provider: chat.provider,
    options: chatOptionsOf(chat),
    restrictions: { sandbox_enabled: chat.sandbox_enabled, edit_scope_enabled: chat.edit_scope_enabled },
    written_only: !whole,
    leftovers,
  };
}

/** 会話に残した、片付けずに残ったものの文（同じ名前でやり直していれば 1 つにする）。last = いま外すときの文（まだ会話に書いていない） */
function leftoversOf(events: Pick<ChatStoreDeps["events"], "list">, chatId: number, last: string | null): string[] {
  const noted = events.list(chatId).flatMap((e) => (e.type === "notice" && e.data.leftover ? [e.data.message] : []));
  return [...new Set(last === null ? noted : [...noted, last])];
}

/** 戻す文を書く（予約の行を外すのと同じトランザクションで。分けると、間で終了したときに文が消えるか、2 つになる） */
export function returnDraft(store: Pick<ChatStoreDeps, "chats" | "events" | "returnedDrafts">, chatId: number, gone: ReservedGone, box: Outbox): void {
  const { item, why, leftover } = gone;
  const chat = store.chats.get(chatId);
  if (!chat || why !== "cancelled") return;
  const toScreen = leavesEmptyChat(store.events, chatId, gone, box);
  const whole = item.move.from_draft !== null;
  if (!whole && !toScreen) return;
  const { text, attachments } = whole ? item : { text: "", attachments: [] };
  store.returnedDrafts.add({ project_id: chat.project_id, chat_id: toScreen ? null : chatId, body: { text, attachments, new_chat: toScreen ? newChatOf(chat, item, leftoversOf(store.events, chatId, leftover)) : null } });
}
