// snippets の画面の保存（キーは kickoff:snippets:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, flag, json, single } from "@/foundation/ui/storage";
import { parseSnippetDraft, type SnippetDraft } from "./snippetDraft";

export const storage = defineSettings("snippets", {
  /** 入力欄の枠の中の定型文の列を出さないか（設定の「表示」・タブの列の「表示」・定型文の列の右クリック。どのチャットでも同じ。初めは出す） */
  rowHidden: single(flag(false), { storedAs: "bar-hidden" }),
  /** 定型文の追加・編集の保存していない書きかけ（キーは定型文の ID か、新規は new:<プロジェクト | all>。保存した・キャンセルした・定型文を消したら消す。SnippetForm.tsx） */
  formDraft: family(json<SnippetDraft | null>(parseSnippetDraft, null, (v) => v === null), { ids: true }),
});
