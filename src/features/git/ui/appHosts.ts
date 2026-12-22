// git がアプリの根に置く物: コミットのメッセージの書きかけの片付け（消したプロジェクト・消したワークツリー）
import type { AppHost } from "@/foundation/ui/shell/points";
import { projectDraftCleanup, worktreeDraftCleanup } from "@/foundation/ui/shell/draftCleanup";
import { storage } from "./storage";

export const gitHosts: AppHost[] = [
  projectDraftCleanup("git.draftCleanup", [storage.settings.commitMessage]),
  worktreeDraftCleanup("git.worktreeDraftCleanup", storage.settings.commitMessage),
];
