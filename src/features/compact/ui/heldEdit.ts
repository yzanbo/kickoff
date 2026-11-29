import { useEffect } from "react";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { setKeepAlive } from "@/features/chat/ui";
import { settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "./storage";
import type { HeldEdit } from "./storedHeldEdit";

export type { HeldEdit } from "./storedHeldEdit";

/** この画面で始めたばかりの書き直し（文の終わりにピントを置く。戻ったときに出ていた欄は、離れる前にピントがあったときだけ戻す） */
const fresh = new Set<number>();

/** 書き直している文と添付の下書き（入力欄の店） */
export const heldEditDraft = (chatId: number): ComposerDraft => settingDraft(storage.settings.heldEditText(chatId), storage.settings.heldEditAttachments(chatId));

/** 預かった指示の書き直しを始める（吹き出しの鉛筆。チャット欄が書き直しの欄に入れ替わる。同じ指示を書き直していれば、書いている文のまま） */
export function startHeldEdit(chatId: number, edit: HeldEdit) {
  // 書き直している間は、タブを裏に回しても会話の欄を止めない（書き直しの欄と、送る順を止めておく知らせを続ける）
  setKeepAlive(chatId, "heldEdit", true);
  if (readSetting(storage.settings.heldEdit(chatId))?.id !== edit.id) heldEditDraft(chatId).write({ text: edit.text, attachments: edit.attachments });
  writeSetting(storage.settings.heldEdit(chatId), edit);
  fresh.add(chatId);
}

/** 始めたばかりか（1 回だけ真。HeldEditComposer が文の終わりにピントを置く） */
export const takeFreshHeldEdit = (chatId: number): boolean => fresh.delete(chatId);

/** 書き直しを終える（保存した・やめた・チャットを消した）: 書いていた文と添付も残さない */
export function endHeldEdit(chatId: number) {
  setKeepAlive(chatId, "heldEdit", false);
  writeSetting(storage.settings.heldEdit(chatId), null);
  heldEditDraft(chatId).write({ text: "", attachments: [] });
}

/**
 * そのチャットで書き直している預かった指示（なければ null）。画面を替える・開き直すでも残す。
 * 残っていた書き直しを出すときも、会話の欄を止めない印を付け直す（外すのは終えたとき。隠れても外さない）
 */
export function useHeldEdit(chatId: number): HeldEdit | null {
  const [edit] = useSetting(storage.settings.heldEdit(chatId));
  const has = edit !== null;
  useEffect(() => {
    if (has && chatId >= 0) setKeepAlive(chatId, "heldEdit", true);
  }, [chatId, has]);
  return edit;
}
