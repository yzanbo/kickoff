// 送信待ちの書き直しの書きかけの店（保存は queue の queuedEdits。チャットごと・指示の ID ごと）
import { readSetting, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import { draftFiles, keyedDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "./storage";
import type { QueuedEdits } from "./storedQueuedEdits";

const settingOf = (chatId: number) => storage.settings.queuedEdits(chatId);

/**
 * そのチャットの書き直しを書き換える（関数で前の値から）。閉じた欄の、アップロードの途中・失敗した添付は捨てる（店の外の draftFiles が持っているので、残すと次に開いたときに戻る）。
 * ほかのウィンドウで閉じたことは届かず、そのあとで終わったアップロードも残っているので、開くときにも捨てる
 */
export function writeQueuedEdits(chatId: number, change: (prev: QueuedEdits) => QueuedEdits) {
  const prev = readSetting(settingOf(chatId));
  const next = change(prev);
  if (next === prev) return;
  // 書き直しが残っていない間に外す（残っていると、もう残してある添付まで消す）
  const drop = (from: QueuedEdits, other: QueuedEdits) => Object.keys(from).forEach((id) => id in other || draftFiles(queuedFilesDraft(chatId, id)).clear());
  drop(next, prev);
  writeSetting(settingOf(chatId), next);
  drop(prev, next);
}

/**
 * その指示の書き直しの欄で足した添付を、入力欄の下書きの店の形にしたもの（useDraftFiles に渡す。アップロードの途中で欄が外れても、
 * 終わった添付をここへ足す。欄を閉じた（やめた・保存した）あとに終わったものは捨てる）
 */
export function queuedFilesDraft(chatId: number, id: string): ComposerDraft {
  return keyedDraft(`queue:${chatId}:${id}`, () => ({
    read: () => {
      const edit = readSetting(settingOf(chatId))[id];
      return { text: edit?.text ?? "", attachments: edit?.added ?? [] };
    },
    write: (next) => {
      if (!next.attachments) return;
      const added = [...next.attachments];
      writeQueuedEdits(chatId, (prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], added } } : prev));
    },
    subscribe: (listener) => subscribeSetting(settingOf(chatId), listener),
  }));
}
