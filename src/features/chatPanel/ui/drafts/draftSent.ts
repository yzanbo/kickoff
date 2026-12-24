// 送る前の新しいチャット（下書き）を送ってチャットができたときの、タブの置き換え。
// できるまで（新しいワークツリーを作るなら数秒）に、送ったウィンドウが閉じた・タブをほかのウィンドウへ移したときのために、送ったウィンドウが受けた答え（NewChatPage）と、
// どのウィンドウにも届くコアの知らせ（draftWindows.ts の draft_sent）の両方から呼ぶ。どちらが先でも、タブのあるウィンドウが 1 回だけ替える
import type { Chat } from "@shared/chat/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { chatsApi } from "@/features/chat/ui";
import { claimVoiceHandoff, newChatDraft } from "@/features/composer/ui";
import { replaceWithChat } from "@/features/panel/ui";
import { moveDraftSidePanel } from "@/features/chatPanel/ui/agents/draftSide";
import { draftTabPlaces } from "@/features/chatPanel/ui/panelFollow";

/** このウィンドウの下書き key のタブを、できたチャットのタブに替える（下書きはタブと一緒に消える）。返り値は、替えたか（このウィンドウにタブがなければ何もしない） */
export function draftBecameChat(key: string, chat: Chat): boolean {
  const place = draftTabPlaces().find((p) => p.key === key);
  if (!place) return false;
  // 固定していた下書きは、できたチャットも固定する（送るまでの間に固定を付け外ししていても、いまの値で）
  if (newChatDraft(key)?.pinned) void chatsApi.pinChat(chat.id, true).catch(reportFailure("ピン留めできませんでした"));
  // 音声モードの間に送ったなら、できたチャットのチャット欄で続ける（タブを替えると下書きのチャット欄が閉じて音声モードも終わるので、先に決める）
  claimVoiceHandoff(chat.id);
  // 下書きの右の欄（開いたノートなど）は、できたチャットの右の欄へ移す
  moveDraftSidePanel(key, chat.id);
  replaceWithChat(place.panel, key, chat);
  return true;
}
