// compact がアプリの根に置く物: 書きかけの片付け（消したプロジェクトの圧縮指示・消したチャットの預かった指示の書き直し）
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { onServerEvent } from "@/foundation/ui/api/events";
import { storage } from "./storage";
import { endHeldEdit } from "./heldEdit";

/** チャットを消したら、そのチャットの預かった指示の書き直しを消す（保存は全ウィンドウで共有なのでメインのウィンドウだけで） */
function useHeldEditCleanup() {
  useEffect(() => onServerEvent("chat_deleted", (e) => endHeldEdit(e.id)), []);
}

export const compactHosts: AppHost[] = [
  projectDraftCleanup("compact.draftCleanup", [storage.settings.promptDraft]),
  { id: "compact.heldEditCleanup", windows: "main", useEffect: useHeldEditCleanup },
];
