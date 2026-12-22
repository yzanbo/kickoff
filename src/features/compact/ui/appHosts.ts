// compact がアプリの根に置く物: 書きかけの片付け（消したプロジェクトの圧縮指示・消したチャットの預かった指示の書き直し）
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";

export const compactHosts: AppHost[] = [
  projectDraftCleanup("compact.draftCleanup", [storage.settings.promptDraft]),
];
