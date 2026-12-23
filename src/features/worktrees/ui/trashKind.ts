// ゴミ箱の種類 worktree（消したワークツリー）・branch（消したブランチの控え）の行の描き方と、外付けのディスクへ戻す間の進み具合
import { GitBranch, GitBranchMinus } from "lucide-react";
import type { TrashKindView } from "@/features/trash/ui";
import { watchRestoreProgress } from "./cleanupNotices";

export const worktreeTrashKind: TrashKindView = { kind: "worktree", icon: () => GitBranch, whileRestoring: watchRestoreProgress };
export const branchTrashKind: TrashKindView = { kind: "branch", icon: () => GitBranchMinus };
