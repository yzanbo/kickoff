// チャットの家系をたどる（祖先・いちばん上の親・先祖と一緒に選んだ子チャットを除く・子孫の状態）。子孫の状態は、入力欄の上の子チャットのピル・タブの子チャットの印・サイドバーの「子チャット n」が同じ数え方を使う
import type { AgentState, Chat } from "@shared/chat/types";
import { ancestors, walkDown } from "@shared/foundation/tree";

/** 親から根までの祖先（根 → 親の順。親のないチャットは空）。読み込んだ一覧になければ、たどれたところまで（輪になっていても止まる） */
export function ancestorsOf<T extends Pick<Chat, "id" | "parent_chat_id">>(chat: T, lookup: (id: number) => T | undefined): T[] {
  return ancestors(chat, (c) => (c.parent_chat_id === null ? undefined : lookup(c.parent_chat_id)), { key: (c) => c.id });
}

/** いちばん上の親（子チャットでないチャット）。親が読み込んだ一覧になければ、たどれたところまで（輪になっていても止まる） */
export function rootChatOf<T extends Pick<Chat, "id" | "parent_chat_id">>(chat: T, lookup: (id: number) => T | undefined): T {
  return ancestorsOf(chat, lookup)[0] ?? chat;
}

/**
 * 選んだチャットのうち、先祖（親・親の親…）も選んでいないものだけ（並びはそのまま）。
 * アーカイブ・削除は子孫も一緒に扱うので、先祖と一緒に選んだ子チャットを別に送ると、消えたものを消そうとして断られる・先にしまった子が戻らなくなる。
 * parentOf はチャットの ID から親の ID（親のないチャット・分からなければ null。選んでいない途中の先祖もたどる）
 */
export function topmostChats<T extends Pick<Chat, "id">>(chats: readonly T[], parentOf: (id: number) => number | null): T[] {
  const picked = new Set(chats.map((c) => c.id));
  return chats.filter((c) => !ancestors(c.id, (id) => parentOf(id) ?? undefined).some((id) => picked.has(id)));
}

/**
 * まとめて操作したチャット chats のうち、済んだもの（選んだものから外す。並びはそのまま）。asked は送ったもの、sent はそのうちできたもの。
 * 残るのは、断られたものと、それについていくはずだった子孫（先祖と一緒に選んだので送っていないもの）。もうその形なので送らなかったものは、済んだほうに入れる
 */
export function settledOf<T extends Pick<Chat, "id">>(chats: readonly T[], asked: readonly T[], sent: readonly T[], parentOf: (id: number) => number | null): T[] {
  const done = new Set(sent.map((c) => c.id));
  const refused = new Set(asked.flatMap((c) => (done.has(c.id) ? [] : [c.id])));
  return chats.filter((c) => done.has(c.id) || ![c.id, ...ancestors(c.id, (id) => parentOf(id) ?? undefined)].some((id) => refused.has(id)));
}

/**
 * 子孫の状態（木の順）。アーカイブ済みとその下は入れない（withArchived なら入れる。親ごとアーカイブしたとき）。
 * depth: どの深さまで数えるか（1 = 直接の子だけ。省けば全部）。輪になっていても止まる
 */
export function descendantStates(
  chatId: number,
  childrenOf: (id: number) => readonly Chat[] | undefined,
  stateOf: (chat: Chat) => AgentState,
  { withArchived = false, depth }: { withArchived?: boolean; depth?: number } = {},
): AgentState[] {
  const states: AgentState[] = [];
  walkDown(
    childrenOf(chatId) ?? [],
    (c) => childrenOf(c.id) ?? [],
    (c) => {
      if (c.archived_at && !withArchived) return false;
      states.push(stateOf(c));
    },
    { key: (c) => c.id, seen: [chatId], ...(depth !== undefined ? { max: depth - 1 } : {}) },
  );
  return states;
}
