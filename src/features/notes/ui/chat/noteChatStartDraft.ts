// ノートのチャットの最初の指示の書きかけ（まだチャットのないノートごと。文と添付）。ノートを替える・欄を閉じる・開き直すでも残す。
// AI に見せないノートへ入れたときは、最初の指示の書きかけを消す（ノートのチャットを持てない）。ノートを動かした・ゴミ箱に入れた・プロジェクトを消したときは、ノート本文の書きかけ（storage の draft。キーは同じ「プロジェクト:パス」）も一緒に付け替える・消す
import { useEffect } from "react";
import type { NoteList } from "@shared/notes/types";
import { clearStoredIds, readSetting, storedIds, writeSetting, type SettingFamily } from "@/foundation/ui/storage";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { clearDraft, draftGone, draftMoved, settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "@/features/notes/ui/storage";
import { noteKeyPath, type NoteArea } from "@shared/notes/areas";
import type { NoteMove } from "@/features/notes/ui/notePanel";
import { isStaleStartKey, isStartKeyUnder, keepsStartDraft, movedStartKey, noteChatStartKey } from "./noteChatStartKey";

/** 最初の指示の書きかけ（文と添付）の保存 */
const START_FAMILIES = [storage.settings.chatStartDraft, storage.settings.chatStartAttachments] as const;
/** 上と、ノート本文の書きかけ（開いているノートの未保存の文。noteLeave.ts の noteDocKey と同じキー = パスは置き場を含めた noteKeyPath） */
const NOTE_FAMILIES = [...START_FAMILIES, storage.settings.draft] as const;

/** 保存のキー（noteChatStartKey）の最初の指示の入力欄の下書き */
const startDraftOfKey = (key: string): ComposerDraft => settingDraft(storage.settings.chatStartDraft(key), storage.settings.chatStartAttachments(key));

/** そのノートの最初の指示の入力欄の下書き */
export function noteChatStartDraft(projectId: number, path: string): ComposerDraft {
  return startDraftOfKey(noteChatStartKey(projectId, path));
}

/** チャットを作ったとき: そのノートの書きかけを消す */
export const forgetNoteChatStartDraft = (projectId: number, path: string) => clearDraft(noteChatStartDraft(projectId, path));

/** ノート・フォルダをゴミ箱に入れた（at）・プロジェクトを消した（at を省く = どの置き場も）とき: その中の書きかけ（最初の指示と本文）を消す */
export function forgetNoteDrafts(projectId: number, at?: { area: NoteArea; path: string }) {
  const under = at && noteKeyPath(at.area, at.path);
  // 書きかけに付いて生きるもの（要約の案）も消す（保存を消す前に、消すキーを読む）
  for (const key of storedIds(storage.settings.chatStartDraft)) if (isStartKeyUnder(key, projectId, under)) draftGone(startDraftOfKey(key).id);
  for (const family of NOTE_FAMILIES) clearStoredIds(family, (key) => isStartKeyUnder(key, projectId, under));
}

/** 動かしたノート・フォルダの中の ID の値を、動かした先の ID へ移す（keep でなければ移さずに消す） */
function moveIds(family: SettingFamily<unknown>, move: Parameters<typeof movedStartKey>[1], keep: boolean) {
  for (const key of storedIds(family)) {
    const next = movedStartKey(key, move);
    if (next === null || next === key) continue;
    if (keep) writeSetting(family(next), readSetting(family(key)));
    writeSetting(family(key), family.shape.initial);
  }
}

/**
 * ノート・フォルダを動かした（名前を変えた。画面でも AI でも）とき: 書きかけ（最初の指示と本文）も動かした先のノートに付け替える
 * （本文の書きかけが古いキーに残ると、動かした先で開いたノートに戻らず、消えたように見えるため）。AI に見せないノートへ入れたときは最初の指示を消す（keepsStartDraft）
 */
export function moveNoteDrafts({ projectId, area, from, to, toProjectId = projectId, toArea = area }: NoteMove) {
  const move = { projectId, from: noteKeyPath(area, from), to: noteKeyPath(toArea, to), toProjectId };
  // 書きかけに付いて生きるもの（要約の案）も付け替える・消す（保存を移す前に、移すキーを読む）
  for (const key of storedIds(storage.settings.chatStartDraft)) {
    const next = movedStartKey(key, move);
    if (next === null || next === key) continue;
    if (keepsStartDraft(toArea)) draftMoved(startDraftOfKey(key).id, startDraftOfKey(next).id);
    else draftGone(startDraftOfKey(key).id);
  }
  for (const family of START_FAMILIES) moveIds(family, move, keepsStartDraft(toArea));
  moveIds(storage.settings.draft, move, true);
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
    for (const family of START_FAMILIES) clearStoredIds(family, (key) => isStaleStartKey(key, projectId, files));
  }, [projectId, list]);
}
