// ゴミ箱の種類 worktree（消したワークツリー）の行の描き方と、外付けのディスクへ戻す間の進み具合
import { GitBranch } from "lucide-react";
import type { TrashKindView } from "@/features/trash/ui";
import { watchRestoreProgress } from "./cleanupNotices";

export const worktreeTrashKind: TrashKindView = { kind: "worktree", icon: () => GitBranch, whileRestoring: watchRestoreProgress };
