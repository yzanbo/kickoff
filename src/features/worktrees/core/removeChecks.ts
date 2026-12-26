// ワークツリーを消す直前の断り（画面・AI・スマホ・タスクの片付けのどれもここを通る）。Conflict にすると、AI には作業中のチャットがあると伝わるので Invalid
import type { GitWorktree } from "@shared/foundation/workplace";
import { localRef } from "@shared/foundation/worktreeBase";
import type { MoveBases } from "@/features/chat/core/index";
import { Invalid } from "@/foundation/core/errors";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { realBranchName } from "@/foundation/core/workplace/reads";
import type { inspectWorktree } from "./inspect";
import type { FinishOptions } from "./removeTypes";

type Facts = Pick<Awaited<ReturnType<typeof inspectWorktree>>, "folder" | "branch" | "changes">;

/** ブランチも消すのに、違う綴り（git switch Fix）で取り出していれば断る。綴りのまま進めると、git はそのブランチを見つけられず、消していないのに消えたと伝わる */
export async function assertSpelling(repo: string, branch: string): Promise<void> {
  const real = await realBranchName(repo, branch);
  if (real !== branch) throw new Invalid(`このワークツリーは、ブランチ「${real}」を「${branch}」という綴りで取り出しているので、ブランチごと消せません。ワークツリーの中で git switch ${real} を実行してからもう一度試すか、ブランチを残してワークツリーだけを消してください`);
}

export async function assertRemovable(repo: string, target: GitWorktree, facts: Facts, opts: Pick<FinishOptions, "force" | "deleteBranch">, moveBases: Pick<MoveBases, "assertFree" | "movingTo">): Promise<void> {
  const volume = facts.folder !== "present" ? await missingVolumeOf(target.root) : null;
  if (volume !== null) throw new Invalid(`ワークツリーのあるディスク「${volume}」が見えません。外れているかもしれないので、片付けられません（つなぎ直してから、もう一度試してください）`);
  // git worktree remove と同じ守り（変更ごと消すのは確かめてから force で頼まれたときだけ）
  if (target.locked) throw new Invalid("ロックされたワークツリーは消せません（git worktree unlock で外してから消してください）");
  if (!opts.force && facts.changes === null) throw new Invalid("ワークツリーにコミットしていない変更があるか調べられませんでした");
  if (!opts.force && facts.changes !== 0) throw new Invalid(`ワークツリーにコミットしていない変更があります（${facts.changes} ファイル）`);
  const moving = moveBases.movingTo(target.root);
  if (moving !== null) throw new Invalid(`チャット「${moving}」がこのワークツリーへ移る予約をしているので、片付けられません（先に、そのチャットで予約をやめてください）`);
  if (opts.deleteBranch && facts.branch !== null) await moveBases.assertFree(repo, [localRef(facts.branch)]);
}
