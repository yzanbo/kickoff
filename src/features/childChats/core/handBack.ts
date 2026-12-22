import { type Chat, chatName } from "@shared/chat/types";
import type { HandoffBody, HandoffResult } from "@shared/childChats/types";
import { lastReplyOfTurn } from "@shared/chat/handoff";
import type { ChatRunPort, ChatStoreDeps } from "@/features/chat/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";

/**
 * 子チャットの作業の最後の返答を、直接の親チャットに渡す（引用・見出しは付けず、返答のまま）。via:
 * composer = 親の入力欄に入れる（入れるのは画面。ここは渡す文を返して記録するだけ）/ send = 今すぐ送る（親が作業していなければ送り、作業中なら伝える）/
 * queue = 親の送信待ちの最後に足す（作業していなくても送らない）。親の発言には出どころ handoff_from を付け、子には渡したことの記録 handoff を残し、子を既読にする。
 * keepWhenHeld = 作業場所の片付け中の親へも、断らずに送信待ちへ留める（自動で渡すとき。断ると、頼んだまとめが知らせもなく届かない）。
 * 親のないチャット・最後まで終わっていない作業・返答のない作業は 400、親が見つからなければ 404、親がアーカイブ済みなら 409
 */
export async function handBackToParent(deps: { store: Pick<ChatStoreDeps, "chats" | "events" | "projects">; runner: ChatRunPort }, child: Chat, { via, turn_event_id }: HandoffBody, { keepWhenHeld = false }: { keepWhenHeld?: boolean } = {}): Promise<HandoffResult> {
  const { store, runner } = deps;
  if (child.parent_chat_id === null) throw new Invalid("親チャットのないチャットからは渡せません");
  const parent = store.chats.get(child.parent_chat_id);
  if (!parent) throw new NotFound("親チャットが見つかりません");
  if (parent.archived_at) throw new Conflict("親チャットはアーカイブされています（戻してから渡してください）");
  const events = store.events.list(child.id);
  const end = events.find((e) => e.id === turn_event_id);
  if (end?.type !== "result") throw new Invalid("作業の終わりのところからだけ渡せます");
  if (end.data.status !== "completed") throw new Invalid("止めた・失敗した作業の返答は渡せません");
  const text = lastReplyOfTurn(events, turn_event_id);
  if (text === null) throw new Invalid("この作業には渡す返答がありません");
  const marks = { handoff_from: { chat_id: child.id, title: chatName(child, "ui") } };
  let sent: HandoffResult["sent"] = null;
  if (via === "send") sent = (await runner.message(parent.id, { text, ...marks, when: "now" }, { keepWhenHeld })).result;
  else if (via === "queue") {
    await runner.message(parent.id, { text, ...marks, when: "later", hold: true });
    sent = "queued";
  }
  store.events.add(child.id, { type: "handoff", via, parent_chat_id: parent.id, turn_event_id });
  // 渡したら既読にする（答えを読んで、どうするかを決めたので。カードで書き出しを見ただけでは既読にしない）
  if (child.unread) store.chats.setUnread(child.id, false);
  return { text, parent_chat_id: parent.id, sent };
}
