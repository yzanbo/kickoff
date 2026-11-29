// 新しい子チャットの書きかけ（最初の指示の文・添付・選び直した AI と引き継ぐか。親のチャットごと）。タブを移る・閉じる・開き直すでも残し、作ったら・親を消したら消す
import { writeSetting } from "@/foundation/ui/storage";
import { settingDraft, type ComposerDraft } from "@/features/composer/ui";
import { storage } from "@/features/conversation/ui/storage";
import { NO_CHILD_CHOICE } from "@/features/conversation/ui/storedChildChoice";

/** 親のチャットの新しい子チャットの入力欄の下書き（同じ親の新しい子チャットのタブは同じ下書き） */
export const newChildDraft = (parentId: number): ComposerDraft => settingDraft(storage.settings.newChildDraft(parentId), storage.settings.newChildAttachments(parentId));

/** 子チャットを作った・親のチャットを消したとき: 書きかけと選び直したものを残さない */
export function forgetNewChildDraft(parentId: number) {
  writeSetting(storage.settings.newChildDraft(parentId), "");
  writeSetting(storage.settings.newChildAttachments(parentId), []);
  writeSetting(storage.settings.newChildChoice(parentId), NO_CHILD_CHOICE);
}
