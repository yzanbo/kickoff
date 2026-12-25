// サブエージェントへの入力欄の書きかけ（文と、送る前の添付。カードの「伝える」と右の欄の画面で共通）
import { settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "./storage";

export const tellDraftOf = (chatId: number, entryKey: string): ComposerDraft => {
  const key = `${chatId}:${entryKey}`;
  return settingDraft(storage.settings.tellDraft(key), storage.settings.tellAttachments(key));
};
