// 送信待ちの書き直しの書きかけの店（保存は queue の queuedEdits。チャットごと・指示の ID ごと）
import type { QueuedMessage } from "@shared/chat/types";
import { readSetting, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import { draftFiles, keyedDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "./storage";
import type { QueuedEdits } from "./storedQueuedEdits";

const settingOf = (chatId: number) => storage.settings.queuedEdits(chatId);

/**
 * そのチャットの書き直しを書き換える（関数で前の値から）。閉じた欄の、アップロードの途中・失敗した添付は捨てる（店の外の draftFiles が持ち続けないように）。
 * ほかのウィンドウで閉じたことは届かないが、開き直した欄は残す先が別なので（opened）、前の欄の添付は入らない
 */
export function writeQueuedEdits(chatId: number, change: (prev: QueuedEdits) => QueuedEdits) {
  const prev = readSetting(settingOf(chatId));
  const next = change(prev);
  if (next === prev) return;
  writeSetting(settingOf(chatId), next);
  for (const [id, { opened }] of Object.entries(prev)) if (next[id]?.opened !== opened) draftFiles(queuedFilesDraft(chatId, id, opened)).clear();
}

/** messages の書き直す欄を開いたもの（もう開いているものは、書いている途中の文のまま）。opened は開くたびに新しくする（前に開いた欄の途中の添付が、終わったあとに入らないように） */
export const openEdits = (prev: QueuedEdits, messages: readonly QueuedMessage[]): QueuedEdits => ({
  ...prev,
  ...Object.fromEntries(messages.filter((m) => !prev[m.id]).map((m) => [m.id, { text: m.text, attachments: m.attachments, added: [], opened: crypto.randomUUID() }])),
});

/**
 * その指示の書き直しの欄で足した添付を、入力欄の下書きの店の形にしたもの（useDraftFiles に渡す。アップロードの途中で欄が外れても、
 * 終わった添付をここへ足す。欄を閉じた（やめた・保存した）・閉じて開き直した（opened が違う）あとに終わったものは捨てる）
 */
export function queuedFilesDraft(chatId: number, id: string, opened: string): ComposerDraft {
  /** この回に開いた欄（閉じた・開き直していれば undefined） */
  const editIn = (edits: QueuedEdits) => (edits[id]?.opened === opened ? edits[id] : undefined);
  return keyedDraft(`queue:${chatId}:${id}:${opened}`, () => ({
    read: () => {
      const edit = editIn(readSetting(settingOf(chatId)));
      return { text: edit?.text ?? "", attachments: edit?.added ?? [] };
    },
    write: (next) => {
      if (!next.attachments) return;
      const added = [...next.attachments];
      writeQueuedEdits(chatId, (prev) => {
        const edit = editIn(prev);
        return edit ? { ...prev, [id]: { ...edit, added } } : prev;
      });
    },
    subscribe: (listener) => subscribeSetting(settingOf(chatId), listener),
  }));
}
