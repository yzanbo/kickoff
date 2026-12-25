// サブエージェントへの入力欄の書きかけ（文と、送る前の添付。カードの「伝える」と右の欄の画面で共通）
import type { ChatDraftOwner } from "@/features/chat/ui";
import { clearDraft, settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storedIds } from "@/foundation/ui/storage";
import { storage } from "./storage";

const { tellDraft, tellAttachments } = storage.settings;

/** このウィンドウで使った欄（添付のアップロードの途中だけだと、まだ何も残っていない） */
const used = new Set<string>();

export const tellDraftOf = (chatId: number, entryKey: string): ComposerDraft => {
  const key = `${chatId}:${entryKey}`;
  used.add(key);
  return settingDraft(tellDraft(key), tellAttachments(key));
};

/** チャットを消したら、その中のサブエージェントへの書きかけもまとめて消す。欄はチャットを開かないと見えないので、「書きかけのあるチャット」には数えない */
export const tellDraftOwner: ChatDraftOwner = {
  id: "subagents",
  families: [tellDraft, tellAttachments],
  marks: false,
  forget: (chatId) => {
    const prefix = `${chatId}:`;
    const keys = new Set([...used, ...[tellDraft, tellAttachments].flatMap((f) => storedIds(f))].filter((id) => id.startsWith(prefix)));
    for (const key of keys) {
      clearDraft(tellDraftOf(chatId, key.slice(prefix.length)));
      used.delete(key);
    }
  },
};
