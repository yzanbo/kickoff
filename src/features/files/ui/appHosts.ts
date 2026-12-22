// files がアプリの根に置く物: 保存していないコードの控えの片付け（消したプロジェクト・消したワークツリー）
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup, worktreeDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";

export const filesHosts: AppHost[] = [
  projectDraftCleanup("files.draftCleanup", [storage.settings.draft]),
  worktreeDraftCleanup("files.worktreeDraftCleanup", storage.settings.draft),
];
