// 予約した移動の元のブランチ。リモートのブランチは、プルリクエストのマージのあとに GitHub 側で消えると、フェッチで手元の控えも消える（止める所がない）ので、
// 予約したときのコミットを覚えて指しておき、消えていたらそこから作る。手元のブランチは Kickoff からは消せないようにしているので、なければ作る所が断る
import { isLocalRef, worktreeBaseLabel, type WorktreeBase, type WorktreeStart } from "@shared/foundation/worktreeBase";
import { keepMoveBase } from "@/foundation/core/workplace/carryBackup";
import { hasRef } from "@/foundation/core/workplace/reads";

/** 消えることのある元（リモートのブランチ）か */
const mayVanish = (base: WorktreeBase | null | undefined): base is Extract<WorktreeStart, { kind: "branch" }> => base?.kind === "branch" && !isLocalRef(base.ref);

/** 元が消えても、待つ間に Git の掃除（gc）でコミットまで消えないように指しておく。指せなくても予約はする（リモートのブランチが残っていれば困らない） */
export async function keepBase(repo: string, base: WorktreeBase | null | undefined, sha: string | undefined, now: number): Promise<void> {
  if (sha !== undefined && mayVanish(base)) await keepMoveBase(repo, sha, now).catch(() => {});
}

/** 移すときの元。元のブランチが消えていれば、予約したときのコミット。gone = 消えた元の呼び名（消えていなければ null） */
export async function baseAtMove(repo: string, base: WorktreeBase | null, sha: string | undefined): Promise<{ base: WorktreeBase | null; gone: string | null }> {
  if (sha === undefined || !mayVanish(base) || (await hasRef(repo, base.ref))) return { base, gone: null };
  return { base: { kind: "commit", sha }, gone: worktreeBaseLabel(base) };
}
