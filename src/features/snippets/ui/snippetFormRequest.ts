// AI が頼んだ定型文の編集欄（add_snippet → コアの知らせ snippet_form）を、メインのウィンドウの定型文のダイアログに開く。保存は利用者が「追加」を押したときだけ
import type { SnippetFormRequest } from "@shared/snippets/types";
import { confirm } from "@/foundation/ui/kit/ask";
import { openAppDialog } from "@/foundation/ui/shell/points";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { newSnippetDraftKey, sameSnippetDraft, type SnippetDraft } from "./snippetDraft";

/** ダイアログを開く頼み（seq は頼むたびに変え、開いたままでも新しい編集欄から描き直す） */
export interface SnippetDialogRequest {
  projectId: number;
  seq: number;
}

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** AI が中身を入れた、新しい定型文の編集欄を開いた定型文のダイアログ */
    snippetForm: SnippetDialogRequest;
  }
}

let seq = 0;

/**
 * 頼まれた中身を、そのプロジェクトの新しい定型文の書きかけ（定型文の列の「定型文を管理」と同じ置き場）に入れてダイアログを開く。
 * 別の中身を書きかけていたら、黙って上書きせずに聞く（置き換えないなら書きかけのまま開く）
 */
export async function openSnippetForm(request: SnippetFormRequest): Promise<void> {
  const setting = storage.settings.formDraft(newSnippetDraftKey(request.project_id));
  const next: SnippetDraft = { label: request.label ?? "", text: request.text, scope: request.scope };
  const current = readSetting(setting);
  const replace =
    current === null ||
    sameSnippetDraft(current, next) ||
    (await confirm({
      title: "書きかけを置き換えますか？",
      message: "AI が用意した定型文で、書きかけの新しい定型文を置き換えます。キャンセルすると、書きかけのまま定型文のダイアログを開きます。",
      confirmLabel: "置き換える",
    })) !== null;
  if (replace) writeSetting(setting, next);
  openAppDialog("snippetForm", { projectId: request.project_id, seq: ++seq });
}
