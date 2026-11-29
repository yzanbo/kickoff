// ノートのチャットの最初の指示の書きかけ（まだチャットのないノートごと。文と添付）。ノートを替える・欄を閉じる・開き直すでも残す
import { readSetting, storedIds, writeSetting } from "@/foundation/ui/storage";
import { settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "@/features/notes/ui/storage";
import { isStartKeyUnder, movedStartKey, noteChatStartKey } from "./noteChatStartKey";

const textOf = (key: string) => storage.settings.chatStartDraft(key);
const attachmentsOf = (key: string) => storage.settings.chatStartAttachments(key);

/** そのノートの最初の指示の入力欄の下書き */
export function noteChatStartDraft(projectId: number, path: string): ComposerDraft {
  const key = noteChatStartKey(projectId, path);
  return settingDraft(textOf(key), attachmentsOf(key));
}

function forgetKey(key: string) {
  writeSetting(textOf(key), "");
  writeSetting(attachmentsOf(key), []);
}

/** 残している書きかけのキー（文か添付のどちらかがあるもの） */
const storedKeys = () => [...new Set([...storedIds(storage.settings.chatStartDraft), ...storedIds(storage.settings.chatStartAttachments)])];

/** チャットを作ったとき: そのノートの書きかけを消す */
export const forgetNoteChatStartDraft = (projectId: number, path: string) => forgetKey(noteChatStartKey(projectId, path));

/** ノート・フォルダをゴミ箱に入れた（path）・プロジェクトを消した（path を省く）とき: その中の書きかけを消す */
export function forgetNoteChatStartDrafts(projectId: number, path?: string) {
  for (const key of storedKeys()) if (isStartKeyUnder(key, projectId, path)) forgetKey(key);
}

/** 画面でノート・フォルダを動かした（名前を変えた）とき: 書きかけも動かした先のノートに付け替える */
export function moveNoteChatStartDrafts(move: { projectId: number; from: string; to: string; toProjectId: number }) {
  for (const key of storedKeys()) {
    const next = movedStartKey(key, move);
    if (next === null || next === key) continue;
    writeSetting(textOf(next), readSetting(textOf(key)));
    writeSetting(attachmentsOf(next), readSetting(attachmentsOf(key)));
    forgetKey(key);
  }
}
