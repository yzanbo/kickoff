// 消すときに一緒に消えるチャットのまとまり（いちばん上の親チャットと、その下のチャット）を作る計算
import type { TrashedChat } from "@/features/chat/core/db/types";

type Member = Omit<TrashedChat, "trashed_with">;

export interface ChatFamily<C extends Member> {
  root: C;
  /** 一緒に消える子チャット・孫チャット */
  below: C[];
  /** 先に別にゴミ箱へ入れた、下のチャットの行の ID（親を完全に消すと一緒に消える） */
  trashed_items: string[];
}

/** chats は、ゴミ箱に入っていないチャットの全部。親がもうない・ゴミ箱にあるチャットは、親のないチャットとして扱う */
export function chatFamilies<C extends Member>(chats: readonly C[], trashed: readonly TrashedChat[]): ChatFamily<C>[] {
  const families = new Map<number, ChatFamily<C> & { items: Set<string> }>();
  const live = new Map(chats.map((c) => [c.id, c]));
  const parentOf = new Map([...chats, ...trashed].map((c) => [c.id, c.parent_chat_id]));
  /** いちばん上の、ゴミ箱に入っていないチャット。ゴミ箱のチャットから始めたら、ゴミ箱の親も通り抜ける */
  const rootOf = (start: Member): C | null => {
    let at: number | null = start.id;
    let found: C | null = null;
    for (const seen = new Set<number>(); at !== null && !seen.has(at); at = parentOf.get(at) ?? null) {
      seen.add(at);
      const chat = live.get(at);
      if (chat) found = chat;
      else if (found) break;
    }
    return found;
  };
  for (const chat of chats) if (rootOf(chat) === chat) families.set(chat.id, { root: chat, below: [], trashed_items: [], items: new Set() });
  for (const chat of chats) {
    const root = rootOf(chat)!;
    if (root !== chat) families.get(root.id)!.below.push(chat);
  }
  for (const chat of trashed) {
    const root = rootOf(chat);
    if (root) families.get(root.id)!.items.add(chat.trashed_with);
  }
  return [...families.values()].map(({ items, ...family }) => ({ ...family, trashed_items: [...items] }));
}
