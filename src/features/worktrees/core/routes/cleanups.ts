// 後片付けの受け口（取り決め @shared/worktrees/contract.ts の worktreeCleanupsContract）。後片付けを持つのは WorktreeCleanups、できなかったものは表の店
import { worktreeCleanupsContract } from "@shared/worktrees/contract";
import type { WorktreeCleanups } from "@/features/worktrees/core/cleanup";
import type { WorktreeStores } from "@/features/worktrees/core/db/stores";
import { NotFound } from "@/foundation/core/errors";
import { implement } from "@/foundation/core/http/implement";

/** 動いている後片付けと、前の終了で打ち切ってできなかった後片付け（画面が起動したときに読んで知らせ、知らせ終えたら消す） */
export function cleanupRoutes({ cleanups, leftovers }: { cleanups: Pick<WorktreeCleanups, "list">; leftovers: WorktreeStores["cleanupLeftovers"] }) {
  return implement(worktreeCleanupsContract, {
    context: { leftoverId: { parse: (raw: string) => raw } },
    "GET /api/worktree-cleanups": { run: () => ({ running: cleanups.list(), leftovers: leftovers.list() }) },
    "DELETE /api/worktree-cleanups/leftovers/:leftoverId": {
      run: ({ leftoverId }) => {
        if (!leftovers.remove(leftoverId)) throw new NotFound("できなかった後片付けの知らせはもうありません");
      },
    },
  });
}
