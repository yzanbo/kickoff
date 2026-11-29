// ノートのチャットの最初の指示の書きかけ（まだチャットのないノートごと。文と添付）。ノートを替える・欄を閉じる・開き直すでも残す。
// ノートを動かした・ゴミ箱に入れた・プロジェクトを消したときは、ノート本文の書きかけ（storage の draft。キーは同じ「プロジェクト:パス」）も一緒に付け替える・消す
import { useEffect } from "react";
import type { NoteList } from "@shared/notes/types";
import { readSetting, storedIds, writeSetting } from "@/foundation/ui/storage";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "@/features/notes/ui/storage";
import { isStartKeyUnder, movedStartKey, noteChatStartKey, staleStartKeys } from "./noteChatStartKey";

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

/** ノート本文の書きかけ（開いているノートの未保存の文。noteLeave.ts の noteDocKey と同じキー） */
const bodyOf = (key: string) => storage.settings.draft(key);

/** ノート・フォルダをゴミ箱に入れた（path）・プロジェクトを消した（path を省く）とき: その中の書きかけ（最初の指示と本文）を消す */
export function forgetNoteDrafts(projectId: number, path?: string) {
  for (const key of storedKeys()) if (isStartKeyUnder(key, projectId, path)) forgetKey(key);
  for (const key of storedIds(storage.settings.draft)) if (isStartKeyUnder(key, projectId, path)) writeSetting(bodyOf(key), null);
}

/**
 * ノート・フォルダを動かした（名前を変えた。画面でも AI でも）とき: 書きかけ（最初の指示と本文）も動かした先のノートに付け替える
 * （本文の書きかけが古いキーに残ると、動かした先で開いたノートに戻らず、消えたように見えるため）
 */
export function moveNoteDrafts(move: { projectId: number; from: string; to: string; toProjectId: number }) {
  for (const key of storedKeys()) {
    const next = movedStartKey(key, move);
    if (next === null || next === key) continue;
    writeSetting(textOf(next), readSetting(textOf(key)));
    writeSetting(attachmentsOf(next), readSetting(attachmentsOf(key)));
    forgetKey(key);
  }
  for (const key of storedIds(storage.settings.draft)) {
    const next = movedStartKey(key, move);
    if (next === null || next === key) continue;
    writeSetting(bodyOf(next), readSetting(bodyOf(key)));
    writeSetting(bodyOf(key), null);
  }
}

/**
 * ノートの一覧を読んだら、一覧にないノートの最初の指示の書きかけを消す（Kickoff の外で動かした・消したノートの分。Kickoff の中の操作はコアの知らせで付け替える）。
 * 本文の書きかけは消さない（利用者が書いた本文で、開けば「ほかで変わった」として残すか選べるため）。
 * フォルダがない（外のディスクを外しているなど）・一覧が上限で切れているときは、ないと言い切れないので消さない。
 * 別ウィンドウでは消さない（コアの知らせで付け替えるのはメインのウィンドウなので、付け替える前の古いキーを消さないように）
 */
export function usePruneNoteChatStartDrafts(projectId: number, list: NoteList | undefined) {
  useEffect(() => {
    if (!list?.exists || list.truncated || isPopoutWindow()) return;
    const files = new Set(list.entries.flatMap((e) => (e.dir ? [] : [e.path])));
    for (const key of staleStartKeys(storedKeys(), projectId, files)) forgetKey(key);
  }, [projectId, list]);
}
