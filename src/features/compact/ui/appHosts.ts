// compact がアプリの根に置く物: 書きかけの片付け（消したプロジェクトの圧縮指示・消したチャットの預かった指示の書き直し）
import type { AppHost } from "@/foundation/ui/shell/points";
import { onMainServerEvent, projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";
import { endHeldEdit } from "./heldEdit";

export const compactHosts: AppHost[] = [
  projectDraftCleanup("compact.draftCleanup", [storage.settings.promptDraft]),
  onMainServerEvent("compact.heldEditCleanup", "chat_deleted", (e) => endHeldEdit(e.id)),
];
