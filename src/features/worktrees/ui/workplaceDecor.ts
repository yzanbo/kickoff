// worktrees が作業場所に添える飾り: チップの説明に元のブランチの様子とワークツリーの実行環境（アプリの URL と対応表 db 5432 → 20101）・ワークツリーの行・ワークツリーを作る / 消す
import { worktreeBaseLines } from "@shared/worktrees/baseStatus";
import type { WorkplaceDecor } from "@/foundation/ui/workplace/workplaceDecor";
import { worktreeEnvLines } from "./worktreeEnvText";
import { WorktreeBar } from "./WorktreeBar";
import { worktreeActions } from "./worktreeActions";

export const worktreesDecor: WorkplaceDecor = {
  id: "worktrees",
  lines: (_projectId, path, list) => {
    const worktree = path === null ? undefined : list?.find((w) => w.path === path);
    return [...worktreeBaseLines(worktree), ...worktreeEnvLines(worktree?.env ?? null)];
  },
  Bar: WorktreeBar,
  actions: worktreeActions,
};
