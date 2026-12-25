// 入力欄の下書きの店（書きかけの文と送る前の添付。残す先ごとに 1 つ。入力欄も外から足す関数も、これだけを読み書きする）
import { useSyncExternalStore } from "react";
import type { Attachment } from "@shared/chat/types";
import { readSetting, subscribeSetting, writeSetting, type Setting } from "@/foundation/ui/storage";
import { createSignal } from "@/foundation/ui/store";
import { appendBlock } from "@/features/chat/ui";
import { mergeAttachments } from "@/features/attachments/ui";
import { storage } from "./storage";

export interface DraftValue {
  text: string;
  /** アップロードできた添付（アップロードの途中のものは入力欄だけが持つ） */
  attachments: readonly Attachment[];
}

export interface ComposerDraft {
  /** 残す先の名前（変わったら、入力欄はその先の中身に入れ替える） */
  readonly id: string;
  read(): DraftValue;
  write(next: Partial<DraftValue>): void;
  /** 中身が変わったら知らせる（ほかの入力欄・外から足したとき） */
  subscribe(listener: () => void): () => void;
}

const NO_ATTACHMENTS: readonly Attachment[] = [];

/** 作った店（残す先の名前 → 店） */
const keyedDrafts = new Map<string, ComposerDraft>();

/**
 * 残す先 id の下書きの店（初めて頼まれたときに make で作り、同じ残す先には同じものを返す。描くたびに作り直すと購読し直しになる）。
 * 設定の一部（承認の書きかけの 1 問・送信待ちの書き直しの 1 件など）を入力欄に読み書きさせるときに使う
 */
export function keyedDraft(id: string, make: () => Omit<ComposerDraft, "id">): ComposerDraft {
  let draft = keyedDrafts.get(id);
  if (!draft) keyedDrafts.set(id, (draft = { id, ...make() }));
  return draft;
}

/** 設定（localStorage）に残す下書き（文と、渡せば添付。ほかの入力欄・別ウィンドウの書き換えも知らせる） */
export function settingDraft(text: Setting<string>, attachments?: Setting<readonly Attachment[]>): ComposerDraft {
  return keyedDraft(attachments ? `${text.key}\n${attachments.key}` : text.key, () => ({
    read: () => ({ text: readSetting(text), attachments: attachments ? readSetting(attachments) : NO_ATTACHMENTS }),
    write: (next) => {
      if (next.text !== undefined) writeSetting(text, next.text);
      if (next.attachments !== undefined && attachments) writeSetting(attachments, next.attachments);
    },
    subscribe: (listener) => {
      const offText = subscribeSetting(text, listener);
      const offAttachments = attachments ? subscribeSetting(attachments, listener) : undefined;
      return () => {
        offText();
        offAttachments?.();
      };
    },
  }));
}

/** 既存のチャットの下書き（チャットの画面・ノートの下の入力欄が同じものを使う） */
export const chatComposerDraft = (chatId: number): ComposerDraft => settingDraft(storage.settings.draft(chatId), storage.settings.attachments(chatId));

let memorySeq = 0;

/** 残さない下書き（入力欄に残す先が渡されなかったとき。画面を開いている間だけ） */
export function memoryDraft(initial: Partial<DraftValue> = {}): ComposerDraft {
  let value: DraftValue = { text: initial.text ?? "", attachments: initial.attachments ?? NO_ATTACHMENTS };
  const changed = createSignal<void>();
  return {
    id: `memory:${++memorySeq}`,
    read: () => value,
    write: (next) => {
      value = { text: next.text ?? value.text, attachments: next.attachments ?? value.attachments };
      changed.emit();
    },
    subscribe: (listener) => changed.subscribe(listener),
  };
}

/** 書いている文の後ろに空行を挟んで足し、添付は同じものを入れ替えて足す（文が空なら文はそのまま） */
export function appendDraft(draft: ComposerDraft, text: string, attachments: readonly Attachment[] = []) {
  const now = draft.read();
  draft.write({
    ...(text ? { text: appendBlock(now.text, text) } : {}),
    ...(attachments.length > 0 ? { attachments: mergeAttachments(now.attachments, attachments) } : {}),
  });
}

/** 書きかけの知らせ（gone = 書きかけごと要らなくなった・moved = 別の残す先 into へ移した。値は ComposerDraft.id。要約の案・アップロードの途中の添付など、書きかけに付いて生きるものが読む） */
export type DraftEvent = { gone: string } | { moved: readonly [from: string, to: string]; into: ComposerDraft };

const draftEvents = createSignal<DraftEvent>();

/** 書きかけの知らせを受ける（やめるときは返り値を呼ぶ） */
export const subscribeDraftEvents = (listener: (event: DraftEvent) => void): (() => void) => draftEvents.subscribe(listener);

/** 書きかけごと要らなくなったと知らせる（利用者が文を空にしただけのときは知らせない） */
export const draftGone = (id: string) => draftEvents.emit({ gone: id });

/** 書きかけを別の残す先へ移したと知らせる */
export const draftMoved = (from: ComposerDraft, into: ComposerDraft) => {
  if (from.id !== into.id) draftEvents.emit({ moved: [from.id, into.id], into });
};

/** 書きかけの移った先を追う（アップロードの途中の添付を、終わったときに今の残す先へ入れる）。追い終えたら stop を呼ぶ */
export function followDraft(draft: ComposerDraft): { at(): ComposerDraft; stop(): void } {
  let now = draft;
  const stop = subscribeDraftEvents((e) => {
    if ("moved" in e && e.moved[0] === now.id) now = e.into;
  });
  return { at: () => now, stop };
}

/** 書きかけの文と送る前の添付を残さない（作った・終えた・持ち主のチャットを消したとき） */
export const clearDraft = (draft: ComposerDraft) => {
  draft.write({ text: "", attachments: NO_ATTACHMENTS });
  draftGone(draft.id);
};

/** チャットを消したとき: 書きかけの文と送る前の添付を残さない */
export const forgetChatDraft = (chatId: number) => clearDraft(chatComposerDraft(chatId));

/** 下書きの文を読み書きする（文は打つたびにすぐ残す） */
export function useDraftText(draft: ComposerDraft): readonly [string, (text: string) => void] {
  const text = useSyncExternalStore(draft.subscribe, () => draft.read().text);
  return [text, (next: string) => draft.write({ text: next })];
}
