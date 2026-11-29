// compact の画面の保存（キーは kickoff:compact:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, draftText, family, json, text } from "@/foundation/ui/storage";
import { parseAttachments } from "@shared/chat/storedAttachments";
import type { Attachment } from "@shared/chat/types";
import { parseHeldEdit, type HeldEdit } from "./storedHeldEdit";

const NO_ATTACHMENTS: readonly Attachment[] = [];

export const storage = defineSettings("compact", {
  /** 圧縮前・圧縮後指示の保存していない書きかけ（キーは「範囲:種類」= all:pre・12:post。保存した・保存した文に戻した・プロジェクトを消したら消す。useCompactPrompt.ts） */
  promptDraft: family(draftText(), { ids: true }),
  /** チャットごとの、書き直している預かった指示（ある = 書き直しの欄を出している。保存した・やめた・チャットを消したら消す。heldEdit.ts） */
  heldEdit: family(json<HeldEdit | null>(parseHeldEdit, null, (v) => v === null), { ids: true }),
  /** 同じく、書き直している文と添付（アップロード済み。入力欄の下書きの店で読み書きする） */
  heldEditText: family(text(), { ids: true }),
  heldEditAttachments: family(json(parseAttachments, NO_ATTACHMENTS, (v) => v.length === 0), { ids: true }),
});
