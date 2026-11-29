// compact の画面の保存（キーは kickoff:compact:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, draftText, family } from "@/foundation/ui/storage";

export const storage = defineSettings("compact", {
  /** 圧縮前・圧縮後指示の保存していない書きかけ（キーは「範囲:種類」= all:pre・12:post。保存した・保存した文に戻した・プロジェクトを消したら消す。useCompactPrompt.ts） */
  promptDraft: family(draftText(), { ids: true }),
});
