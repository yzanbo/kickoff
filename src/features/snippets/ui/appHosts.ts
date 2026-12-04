// snippets がアプリの根に置く物: 消した定型文・プロジェクトの、追加・編集の書きかけの片付けと、AI が頼んだ定型文の編集欄（ダイアログ）
import type { AppDialogProps, AppHost } from "@/foundation/ui/shell/points";
import { lazyPart } from "@/foundation/ui/points";
import { onMainServerEvent } from "@/foundation/ui/shell/draftCleanup";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { newSnippetDraftKey } from "./snippetDraft";
import { openSnippetForm } from "./snippetFormRequest";

/** ダイアログの部品は、AI が頼んだときに読む */
const SnippetFormDialog = lazyPart<AppDialogProps>(() => import("./SnippetFormDialog").then((m) => ({ default: m.SnippetFormDialog })));

export const snippetsHosts: AppHost[] = [
  onMainServerEvent("snippets.draftCleanup", "snippet_deleted", (e) => writeSetting(storage.settings.formDraft(e.id), null)),
  onMainServerEvent("snippets.projectDraftCleanup", "project_deleted", (e) => writeSetting(storage.settings.formDraft(newSnippetDraftKey(e.id)), null)),
  // 知らせはすべての画面に届くので、受けるのはメインのウィンドウだけ（別ウィンドウで重ねて開かない）
  onMainServerEvent("snippets.formRequest", "snippet_form", (e) => void openSnippetForm(e.request)),
  { id: "snippetForm", windows: "main", order: 90, dialog: { id: "snippetForm", Dialog: SnippetFormDialog } },
];
