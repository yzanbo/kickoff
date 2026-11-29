// snippets がアプリの根に置く物: 消した定型文・プロジェクトの、追加・編集の書きかけの片付け
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onServerEvent } from "@/foundation/ui/api/events";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { newSnippetDraftKey } from "./snippetDraft";

/** 消した定型文・プロジェクトの、追加・編集の書きかけを消す（保存は全ウィンドウで共有なのでメインのウィンドウだけで） */
function useSnippetDraftCleanup() {
  useEffect(() => {
    const offSnippet = onServerEvent("snippet_deleted", (e) => writeSetting(storage.settings.formDraft(e.id), null));
    const offProject = onServerEvent("project_deleted", (e) => writeSetting(storage.settings.formDraft(newSnippetDraftKey(e.id)), null));
    return () => {
      offSnippet();
      offProject();
    };
  }, []);
}

export const snippetsHosts: AppHost[] = [{ id: "snippets.draftCleanup", windows: "main", useEffect: useSnippetDraftCleanup }];
