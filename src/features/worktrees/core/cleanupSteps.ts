// 消したワークツリーの後片付けの段を作る（Docker の組を下ろす・取り込み済みのリモートのブランチを消す・本体を最新にする・外付けから Mac 内のゴミ箱へ写す）。
// 段を進めて知らせるのは cleanup.ts、どの段が要るかを決めるのは remove.ts
import type { TrashApi } from "@/features/trash/core/index";
import type { WorkplaceKit } from "@/foundation/core/workplace/kit";
import { listRemotes, upstreamOf } from "@/foundation/core/workplace/reads";
import type { CleanupStepRun } from "./cleanup";
import type { WorktreeEnvService } from "./env/service";
import { copyIntoTrash } from "./trashCopy";

/** リモートとやりとりする git の上限（ms） */
const REMOTE_TIMEOUT_MS = 60_000;

/** リモートのブランチ（remote の名前とブランチの名前） */
export interface RemoteBranch {
  remote: string;
  branch: string;
}

/** ブランチの追いかけ先（「origin/feat-x」。なければ origin の同じ名前。remote がなければ null）。ブランチを消すと追いかけ先の設定も消えるので、消す前に読む */
export async function remoteBranchOf(repo: string, branch: string): Promise<RemoteBranch | null> {
  const upstream = await upstreamOf(repo, branch);
  if (upstream) return upstream;
  const remotes = await listRemotes(repo).catch((): string[] => []);
  return remotes.includes("origin") ? { remote: "origin", branch } : null;
}

export interface CleanupStepDeps {
  envs: Pick<WorktreeEnvService, "downCompose">;
  workplace: Pick<WorkplaceKit, "git">;
  /** 本体を最新にする（git の機能の pull。利用者の操作と同じ順番の鍵の中で） */
  pull(dir: string): Promise<void>;
  trashBin: TrashApi;
}

/** 要る後片付け（どれも、なければ空・null） */
export interface CleanupNeeds {
  repo: string;
  /** 下ろす組（「コンテナとデータも消す」を選び、Kickoff が割り当てた組があるとき） */
  composeNames: readonly string[];
  /** 消すリモートのブランチ（AI の後始末で、GitHub で取り込み済みのとき） */
  remote: RemoteBranch | null;
  /** 最新にする本体のフォルダ（PR がマージされたあとの片付け） */
  pullDir: string | null;
  /** 外付けの隠しフォルダから写すゴミ箱の件 */
  copyTrashId: string | null;
}

/** 後片付けの段（WORKTREE_CLEANUP_STEPS の順。時間のかかる写しは最後） */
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
  const { remote } = needs;
  if (remote) {
    // もう残っていなければ（GitHub がマージのときに消したなど）何もしない
    steps.push({
      step: "remote",
      run: async () => {
        const git = deps.workplace.git(needs.repo, { timeout: REMOTE_TIMEOUT_MS });
        if (!(await git.run(["ls-remote", "--heads", remote.remote, remote.branch])).trim()) return;
        await git.run(["push", remote.remote, "--delete", remote.branch]);
      },
    });
  }
  const { pullDir } = needs;
  if (pullDir) steps.push({ step: "pull", run: () => deps.pull(pullDir) });
  const { copyTrashId } = needs;
  if (copyTrashId) steps.push({ step: "trash_copy", run: (progress) => copyIntoTrash(deps.trashBin, copyTrashId, progress) });
  return steps;
}
