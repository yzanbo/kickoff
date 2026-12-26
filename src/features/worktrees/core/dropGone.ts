// フォルダのないワークツリー（もう消えた・同じ場所が別のものに替わった）の片付け: git のその 1 件の記録だけを外す。いまあるフォルダには触らない
import path from "node:path";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { dropWorktreeRecord } from "@/foundation/core/workplace/folderState";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { BranchGoneError, branchKeptText, branchRemains, deleteSavedBranch, dropBranchItem, saveBranchItem } from "./branchRemove";
import type { WorktreeRemoverDeps } from "./removeTypes";

/** 記録と一緒に片付けるもの */
interface GonePlan {
  branch: string | null;
  /** 控えに入れるコミット（失うものがなければ null） */
  savedTip: string | null;
  /** 失うものの文（ゴミ箱の件の名前に添える） */
  loss: string | null;
  deleteBranch: boolean;
  byChatId: number | null;
}

/** 片付けた結果（branchGone・branchKept は discardWorktree と同じ） */
interface GoneResult {
  trashId: string | null;
  branchGone: BranchGoneError | null;
  branchKept: string | null;
}

/** 記録が外れなかったときだけ投げる。戻せるのはブランチだけなので、件はワークツリーでなくブランチとして残す（外れていたものは名前がないので、番号とフォルダの名前で見分ける） */
export async function dropGoneWorktree({ trashBin, withRepoLock, moveBases }: Pick<WorktreeRemoverDeps, "trashBin" | "withRepoLock" | "moveBases">, project: Project, target: GitWorktree, { branch, savedTip, loss, deleteBranch, byChatId }: GonePlan): Promise<GoneResult> {
  const repo = project.repo_path;
  const name = branch ?? `${savedTip?.slice(0, 7)}（ワークツリー ${path.basename(target.root)}）`;
  const trashId = savedTip ? await saveBranchItem(trashBin, project, { label: `ブランチ ${name}${loss ? `（${loss}）` : ""}`, byChatId, details: { branch, tip: savedTip } }) : null;
  /** 記録がまだあるか（一覧を取れなければ null） */
  const remains = () => listWorktrees(repo, { fresh: true }).then((all) => all.some((w) => w.path === target.path), () => null);
  try {
    await withRepoLock(repo, "user", async () => {
      // 確かめている間に、ほか（git worktree prune など）が先に記録を外していたら、外せたものとして続ける
      await dropWorktreeRecord(repo, target.root).catch(async (e: unknown) => {
        if ((await remains()) !== false) throw e;
      });
      forgetWorktrees(repo);
      if (deleteBranch && trashId && savedTip) await deleteSavedBranch(repo, branch!, { trashId, tip: savedTip }, moveBases);
    });
    return { trashId, branchGone: null, branchKept: null };
  } catch (e) {
    if (e instanceof BranchGoneError) return { trashId, branchGone: e, branchKept: null };
    const left = await remains();
    const branchLeft = branch !== null && (await branchRemains(repo, branch));
    // 控えが要らないのは、コミットを指すもの（ブランチか、外れたワークツリーの記録）が残っているときだけ。読めなければ残っていないとみなし、控えを残す
    const unneeded = trashId !== null && (branch === null ? left : branchLeft) === true;
    if (unneeded) await dropBranchItem(trashBin, repo, trashId);
    if (left !== false) throw e;
    // 記録が外れていれば、ワークツリーはもう片付いている（ほかの git worktree prune と git branch -D が先に消したときも）。ブランチだけが残ったなら、残りの手順を進めて知らせる
    return { trashId: unneeded ? null : trashId, branchGone: null, branchKept: deleteBranch && branchLeft !== false ? branchKeptText(branch!, e) : null };
  }
}
