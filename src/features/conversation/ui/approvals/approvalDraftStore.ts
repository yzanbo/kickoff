// 回答待ちのカードの書きかけの店（保存は conversation の approvalDraft。キーはチャットの ID、中身は承認の ID ごと）。
// 部品が外れても（中央の画面・タブ・プロジェクトを替えた・別ウィンドウへ移した・画面を開き直した）書きかけを戻し、別ウィンドウの書き換えも映す
import { useSyncExternalStore } from "react";
import { readSetting, storedIds, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import type { ComposerDraft } from "@/features/composer/ui";
import { storage } from "@/features/conversation/ui/storage";
import { keepKeys } from "@shared/foundation/record";
import { NO_APPROVAL_DRAFTS, patchDenyDraft, patchQuestionEntry, withApprovalDraft, type ApprovalDraft } from "@/features/conversation/ui/storedApprovalDrafts";

const settingOf = (chatId: number) => storage.settings.approvalDraft(chatId);

/** その承認の書きかけ（なければ undefined） */
export const readApprovalDraft = (chatId: number, approvalId: string): ApprovalDraft | undefined => readSetting(settingOf(chatId))[approvalId];

/** その承認の書きかけを書き換える（null・空なら消す） */
export function writeApprovalDraft(chatId: number, approvalId: string, change: (prev: ApprovalDraft | undefined) => ApprovalDraft | null) {
  const setting = settingOf(chatId);
  const drafts = readSetting(setting);
  const next = withApprovalDraft(drafts, approvalId, change(drafts[approvalId]));
  if (next !== drafts) writeSetting(setting, next);
}

/** 答えた・スキップした・拒否したとき: その承認の書きかけを消す */
export const forgetApprovalDraft = (chatId: number, approvalId: string) => writeApprovalDraft(chatId, approvalId, () => null);

/** チャットを消したとき: そのチャットの書きかけをすべて消す */
export const forgetChatApprovalDrafts = (chatId: number) => writeSetting(settingOf(chatId), NO_APPROVAL_DRAFTS);

/**
 * 回答待ちの一覧にない承認の書きかけを、すべてのチャットから消す（pending は回答待ちの一覧（すべてのプロジェクト）の承認の ID。
 * コアを開き直すと承認の ID はすべて変わり、前の書きかけは答える相手がなくなる。答えた・時間切れも一覧から消えるので同じく消える）
 */
export function pruneStoredApprovalDrafts(pending: ReadonlySet<string>) {
  for (const chatId of storedIds(storage.settings.approvalDraft)) {
    const setting = storage.settings.approvalDraft(chatId);
    const drafts = readSetting(setting);
    const next = keepKeys(drafts, pending);
    if (next !== drafts) writeSetting(setting, next);
  }
}

/** 購読の関数をチャットごとに 1 つにする（描くたびに作ると useSyncExternalStore が購読し直す） */
const subscribers = new Map<number, (listener: () => void) => () => void>();
function subscriberOf(chatId: number) {
  let subscribe = subscribers.get(chatId);
  if (!subscribe) {
    subscribe = (listener) => subscribeSetting(settingOf(chatId), listener);
    subscribers.set(chatId, subscribe);
  }
  return subscribe;
}

/** その承認の書きかけを読む（書き換わったら描き直す） */
export function useApprovalDraft(chatId: number, approvalId: string): ApprovalDraft | undefined {
  return useSyncExternalStore(subscriberOf(chatId), () => readApprovalDraft(chatId, approvalId));
}

const fieldDrafts = new Map<string, ComposerDraft>();

/**
 * 質問の index 番目の「その他」の欄（数）か拒否の欄（"deny"）を、入力欄の下書きの店の形にしたもの（useDraftFiles に渡す。
 * アップロードの途中で欄が外れても、終わった添付をここへ足す）。文は「その他」の文・拒否の理由。同じ欄には同じものを返す
 */
export function approvalFieldDraft(chatId: number, approvalId: string, field: number | "deny"): ComposerDraft {
  const id = `approval:${chatId}:${approvalId}:${field}`;
  const known = fieldDrafts.get(id);
  if (known) return known;
  const draft: ComposerDraft = {
    id,
    read: () => {
      const d = readApprovalDraft(chatId, approvalId);
      if (field === "deny") return d?.kind === "deny" ? { text: d.message, attachments: d.attachments } : { text: "", attachments: [] };
      const entry = d?.kind === "question" ? d.entries[field] : null;
      return { text: entry?.other ?? "", attachments: entry?.attachments ?? [] };
    },
    write: (next) =>
      writeApprovalDraft(chatId, approvalId, (prev) => {
        const attachments = next.attachments && [...next.attachments];
        if (field === "deny") return patchDenyDraft(prev, { ...(next.text !== undefined ? { message: next.text } : {}), ...(attachments ? { attachments } : {}) });
        return patchQuestionEntry(prev, field, { ...(next.text !== undefined ? { other: next.text } : {}), ...(attachments ? { attachments } : {}) });
      }),
    subscribe: subscriberOf(chatId),
  };
  fieldDrafts.set(id, draft);
  return draft;
}
