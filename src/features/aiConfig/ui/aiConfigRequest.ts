// ツールパネルの「AI の設定」タブで特定のファイルを開く頼みの形（declare module で ToolViewOpenRequestMap に足す）
import type { ToolViewOpenRequest } from "@/features/projects/ui";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** AI の設定のタブでそのファイルを開く（line は目立たせる行） */
    aiConfigFile: { path: string; line?: number };
  }
}

/** 「AI の設定」でファイルを開く頼みを作る */
export const aiConfigFileRequest = (path: string, worktree: string | null, line?: number | null): ToolViewOpenRequest => ({
  kind: "aiConfigFile",
  path,
  ...(line ? { line } : {}),
  ...(worktree ? { worktree } : {}),
});
