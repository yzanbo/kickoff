// 消したワークツリーの後片付けの手順を作る（Docker の組を下ろす・GitHub 側のブランチを消す・本体を最新にする・外付けから Mac 内のゴミ箱へ写す）。
// 手順を進めて知らせるのは cleanup.ts、どの手順が要るかを決めるのは remove.ts
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { TrashApi } from "@/features/trash/core/index";
import { folderKey, type CleanupStepRun, type WorktreeCleanups } from "./cleanup";
import type { WorktreeEnvService } from "./env/service";
import { awaitingCopy, copyIntoTrash } from "./trashCopy";

export interface CleanupStepDeps {
  envs: Pick<WorktreeEnvService, "downCompose">;
  /** 本体を最新にする（git の機能の pull。利用者の操作と同じ順番の鍵の中で） */
  pull(dir: string): Promise<void>;
  trashBin: TrashApi;
}

/** 要る後片付け（どれも、なければ空・null） */
export interface CleanupNeeds {
  /** 下ろす組（「コンテナとデータも消す」を選び、Kickoff が割り当てた組があるとき） */
  composeNames: readonly string[];
  /** GitHub 側のブランチを消す（確かめ直すのも消すのも RemoteBranches。消さないなら null） */
  removeRemote: (() => Promise<void>) | null;
  /** 最新にする本体のフォルダ（PR がマージされたあとの片付け） */
  pullDir: string | null;
  /** 外付けの隠しフォルダから写すゴミ箱の件 */
  copyTrashId: string | null;
}

/** 外付けの隠しフォルダにあるゴミ箱の件を Mac 内のゴミ箱へ写す手順 */
const trashCopyStep = (trashBin: TrashApi, id: string): CleanupStepRun => ({ step: "trash_copy", run: (progress) => copyIntoTrash(trashBin, id, progress) });

/** 後片付けの手順（WORKTREE_CLEANUP_STEPS の順。時間のかかる写しは最後） */
export function cleanupSteps(deps: CleanupStepDeps, needs: CleanupNeeds): CleanupStepRun[] {
  const steps: CleanupStepRun[] = [];
  if (needs.composeNames.length > 0) {
    steps.push({
      step: "docker",
      run: async () => {
        const failed = await deps.envs.downCompose(needs.composeNames);
        if (failed.length > 0) throw new Error(failed.join(" / "));
      },
    });
  }
  if (needs.removeRemote) steps.push({ step: "remote", run: needs.removeRemote });
  const { pullDir } = needs;
  if (pullDir) steps.push({ step: "pull", run: () => deps.pull(pullDir) });
  if (needs.copyTrashId) steps.push(trashCopyStep(deps.trashBin, needs.copyTrashId));
  return steps;
}

/**
 * まだ外付けの隠しフォルダにあるゴミ箱の件を、後片付けとして写し直す（起動したとき。終了の上限で打ち切った・落ちた写しの続き。手元のファイルを写すだけで、
 * あとから続けても危なくないため）。写すのに失敗して残した件も試し直す（外付けをつなぎ直していれば写せる）
 */
export function resumeTrashCopies(trashBin: TrashApi, cleanups: Pick<WorktreeCleanups, "start">): void {
  for (const item of trashBin.items.ofKind("worktree")) {
    const details = item.details as WorktreeTrashDetails;
    // 完全に消している途中のものは、消しかけの中身を写さない（ゴミ箱の片付けが続きを消す）
    if (item.project_id === null || !item.origin || !awaitingCopy(details) || item.purge_started_at !== null) continue;
    cleanups.start({ projectId: item.project_id, path: item.origin, branch: details.branch, windowId: null, byChatId: null, trashId: item.id, keys: [folderKey(item.origin)], steps: [trashCopyStep(trashBin, item.id)] });
  }
}
