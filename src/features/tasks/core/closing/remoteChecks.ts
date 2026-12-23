// 残っているブランチの GitHub 側を確かめる（計画とは別の問い合わせ。通信を待たずに計画を出すため）。答えは覚えない（消してよいかの判断に、古い答えを使わない）
import type { Project } from "@shared/projects/types";
import type { RemoteCheckResult } from "@shared/tasks/closing";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import { leftoverKey, type Leftover } from "./leftoversModel";
import type { ClosingPlans } from "./plan";
import type { TaskWorktreesSource } from "./source";

/** 同時に確かめる数（1 つごとに、リモートと GitHub への問い合わせがいくつか要る） */
const CHECKS_AT_ONCE = 3;

/** 並びを保って、同時に limit 個まで進める */
async function mapLimited<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const work = async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await run(items[i]);
  };
  await Promise.all(Array.from({ length: limit }, work));
  return out;
}

export function createRemoteChecks(d: { plans: Pick<ClosingPlans, "leftoversOf">; worktrees(): TaskWorktreesSource | null }) {
  /** 1 つを確かめる（ブランチから外れたワークツリーは、確かめる相手がないので null） */
  const checkOf = async (project: Project, source: TaskWorktreesSource, left: Leftover): Promise<RemoteCheckResult | null> => {
    const branch = left.kind === "worktree" ? left.worktree.branch : left.kind === "branch" ? left.branch : left.target.branch;
    if (branch === null) return null;
    const { target, crossed } = left.kind === "remote_branch" ? left : await source.remoteTargetOf(project, branch);
    const answer = target ? await source.checkRemote(project, target) : { verdict: { kind: "none" as const }, merged_heads: [] };
    return { key: leftoverKey(left), target, crossed, ...answer };
  };

  return async (project: Project, task: TaskRow): Promise<RemoteCheckResult[]> => {
    const source = d.worktrees();
    if (!source) return [];
    const left = await d.plans.leftoversOf(project, task, source, await source.list(project));
    const results = await mapLimited(left, CHECKS_AT_ONCE, (one) => checkOf(project, source, one));
    return results.filter((r) => r !== null);
  };
}
