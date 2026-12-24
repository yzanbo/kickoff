// 長く続けるチャットの会話記録の乗り換え。
// Claude Code は圧縮しても古いやり取りを消さず、同じファイルに書き足し続ける（1.7GB のものがあった）。AI が読むのは最後の要約から後ろだけなので、
// 圧縮した作業が終わったら、直近 3 区切りだけを写した新しいセッションに乗り換え、古い記録は Kickoff のゴミ箱（3 日）へ入れる。
// 画面に出る会話（DB の記録）はすべて残る。残した区切りより前の発言からは会話を写せない（ファイルは Kickoff の控えから戻すので、乗り換えによらず戻せる）
import { chatName, type Chat } from "@shared/chat/types";
import type { ChatStoreDeps, SessionCopyStores } from "./stores";
import { tx } from "@/foundation/core/db/tx";
import type { AgentProvider } from "@/features/ai/core";

/** 古い記録をゴミ箱へ入れる関数（ほかの Kickoff が使っていれば入れない。index.ts が作る） */
export type SessionTrash = (sessionId: string, file: string, ctx: { chat: Chat; label: string }) => Promise<void>;

/**
 * この作業（since より後の記録）で圧縮していたら、直近の区切りだけの新しいセッションに乗り換える。乗り換えたら新しいセッションの ID を返す
 * （圧縮していない・切るものがない・プロバイダーが対応していなければ null）。古い記録は、ほかのチャットも使っていなければゴミ箱へ
 */
export async function switchAfterCompact(
  deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | SessionCopyStores>; provider: AgentProvider; trash?: SessionTrash },
  chatId: number,
  cwd: string,
  since: number,
): Promise<string | null> {
  const { store, provider } = deps;
  const trim = provider.sessions?.trim;
  if (!trim || !store.events.exists(chatId, { after: since, type: "compact" })) return null;
  const chat = store.chats.get(chatId);
  const old = chat?.session_id;
  if (!chat || !old) return null;
  const trimmed = await trim(old, cwd);
  if (!trimmed) return null;
  await replaceSession({ store, trash: deps.trash }, chat, trimmed, "圧縮より前");
  return trimmed.sessionId;
}

/**
 * チャットのセッションを、写して作った新しいセッション（made）に乗り換える（記録のセッションも付け替える。長いチャットの乗り換え・作業場所の移動）。
 * 元の会話の写し元は、新しいセッションに引き継ぐ。元の記録は、元の会話を写した子チャットや、分岐したチャットなどほかのチャットがまだ指していなければゴミ箱へ（返すのはその待ち。label はゴミ箱の行の「〜の」のあと）
 */
export function replaceSession(deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | SessionCopyStores>; trash?: SessionTrash }, chat: Chat, made: { sessionId: string; previousFile: string }, label: string): Promise<void> {
  const { store } = deps;
  const old = chat.session_id;
  tx(store.db, () => {
    if (old) {
      store.events.remapSession(chat.id, old, made.sessionId);
      store.sessionSources.inherit(old, made.sessionId);
    }
    store.chats.update(chat.id, { session_id: made.sessionId });
  });
  // ワークフローを続きから再開できるかは、画面が行のセッションで見る（コミットのあとに、付け替えた行を届け直す）
  for (const e of store.events.list(chat.id, { types: ["workflow"] })) if (e.type === "workflow" && e.data.session_id === made.sessionId) store.events.publish(chat.id, e);
  if (!old || store.sessionUse.isHeld(old)) return Promise.resolve();
  return deps.trash?.(old, made.previousFile, { chat, label: `会話記録（「${chatName(chat, "ui")}」の${label}）` }) ?? Promise.resolve();
}
