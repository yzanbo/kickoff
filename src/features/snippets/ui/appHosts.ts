// snippets がアプリの根に置く物: 消した定型文・プロジェクトの、追加・編集の書きかけの片付け
import type { AppHost } from "@/foundation/ui/shell/points";
import { onMainServerEvent } from "@/foundation/ui/shell/draftCleanup";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { newSnippetDraftKey } from "./snippetDraft";

export const snippetsHosts: AppHost[] = [
  onMainServerEvent("snippets.draftCleanup", "snippet_deleted", (e) => writeSetting(storage.settings.formDraft(e.id), null)),
  onMainServerEvent("snippets.projectDraftCleanup", "project_deleted", (e) => writeSetting(storage.settings.formDraft(newSnippetDraftKey(e.id)), null)),
];
