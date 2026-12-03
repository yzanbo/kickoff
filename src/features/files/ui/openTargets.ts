// ファイルを開く行き先（open({ kind: "file" })。ツールパネルのファイルで開く。閉じていれば開き、別ウィンドウへ移していればそのウィンドウで）
import { openToolView } from "@/features/projects/ui";
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import type { FileTarget } from "@/foundation/ui/navigation/router";

declare module "@/foundation/ui/navigation/open" {
  interface OpenTargetMap {
    /** プロジェクトのファイル（line があればその行へ移る。worktree はワークツリーのフォルダ、なければ本体） */
    file: { projectId: number; path: string; line?: number; worktree?: string | null };
  }
}

export const fileTarget: OpenTargetHandler<"file"> = {
  kind: "file",
  open({ projectId, path, line, worktree }, { replace }) {
    const file: FileTarget = { path, ...(line ? { line } : {}), ...(worktree ? { worktree } : {}) };
    openToolView(projectId, "files", { kind: "file", file }, { replace });
    return true;
  },
};
