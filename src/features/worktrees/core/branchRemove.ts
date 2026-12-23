// ブランチを控えに入れて消す（ワークツリーごと消すとき・フォルダのない記録を片付けるとき・ブランチだけを消すときに同じものを使う）
import { errorMessage } from "@shared/foundation/errors";
import type { Project } from "@shared/projects/types";
import type { BranchTrashDetails } from "@shared/trash/types";
import { localRef } from "@shared/foundation/worktreeBase";
import type { MoveBases } from "@/features/chat/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { branchHeadOf, shaOf } from "@/foundation/core/workplace/reads";
import { branchHolder, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { dropTrashRefs, saveBranchRef, type GitApi } from "@/features/git/core/index";
import type { WorktreeEvents } from "./events";
import { mergeFactsOf, type MergeCheck } from "./inspect";
import { lossText } from "./report";

/**
 * ブランチが消えたあとの失敗（控えを、消えた先に合わせられなかった）。消える前の失敗と違い、フォルダや記録を元へ戻しても
 * ブランチは戻らないので、受けた側はゴミ箱の件と控えを残したまま、消えた先を知らせる
 */
export class BranchGoneError extends Invalid {
  constructor(
    readonly branch: string,
    /** 消えた先のコミット（読めなければ null） */
    readonly sha: string | null,
    reason: string,
  ) {
    super(
      // 知らせによっては長い文の後ろを切るので、戻し方を理由より先に書く
      `ブランチ「${branch}」は消えましたが、ゴミ箱の控えを合わせられませんでした。` +
        (sha ? `消えた先のコミットは ${sha} です（git branch ${branch} ${sha} で戻せます）。` : "ゴミ箱から戻すと、片付け始めたときのコミットに戻ります。") +
        `理由: ${reason}`,
    );
  }
}

/** `git branch -D` の出力の、消した先のコミット（「Deleted branch feat (was <番号>).」。読めなければ null） */
export const deletedTipOf = (out: string): string | null => /\(was ([0-9a-f]{40,64})\)/.exec(out)?.[1] ?? null;

/**
 * 先を控え（saved）に入れたブランチを消す。控えてから消すまでの間に先が進んでいたら、控えを消えた先に直す（消した直後なので、コミットはまだ残っている）。
 * 取り出している作業場所やリベースの途中があれば、git が断る（ふつうの失敗 = ブランチは残っている）。ブランチが消えたあとの失敗だけ BranchGoneError。
 * 移る予約の元かは、呼ぶ側が先に確かめていても、消す直前にもう一度見る（フォルダを移す・控える間に予約できる）
 */
export async function deleteSavedBranch(repo: string, branch: string, saved: { trashId: string; tip: string }, moveBases: Pick<MoveBases, "assertFree">): Promise<void> {
  await moveBases.assertFree(repo, [localRef(branch)]);
  await assertNotHeld(repo, branch);
  // 番号は省かずに出させる（省いた番号だと、控えの先と比べられない）
  const out = await git(repo).run(["-c", "core.abbrev=no", "branch", "-D", branch], { env: { LC_ALL: "C" } });
  const gone = deletedTipOf(out);
  if (gone === null) throw new BranchGoneError(branch, null, "消えた先を読み取れませんでした");
  if (gone === saved.tip) return;
  try {
    await saveBranchRef(repo, saved.trashId, gone);
  } catch (e) {
    throw new BranchGoneError(branch, gone, errorMessage(e));
  }
}

async function assertNotHeld(repo: string, branch: string): Promise<void> {
  const holder = await branchHolder(repo, branch);
  if (holder) throw new Conflict(`ブランチ「${branch}」を作業場所（${holder.root}）が取り出しているので消せません`);
}

/** ブランチを消せずに残した（残ったかもしれない）ことの知らせ */
export const branchKeptText = (branch: string, e: unknown): string => `ブランチ「${branch}」を消せませんでした（${errorMessage(e)}）`;

/** ブランチがまだあるか（読めなければ null）。消すのに失敗したあと、控えがまだ要るかを決める: ほかが先に消していれば、コミットを指すのは控えだけになる */
export const branchRemains = (repo: string, branch: string): Promise<boolean | null> => branchHeadOf(repo, branch).then((head) => head !== null, () => null);

type BranchTrashBin = Pick<TrashApi, "addRecord" | "items">;

/** ブランチだけの件をゴミ箱に作り、先を控えに入れる（控えに入れられなければ、件も残さない）。件の ID を返す */
export async function saveBranchItem(trashBin: BranchTrashBin, project: Project, item: { label: string; byChatId: number | null; details: BranchTrashDetails }): Promise<string> {
  const { id } = trashBin.addRecord({ project_id: project.id, kind: "branch", label: item.label, by_chat_id: item.byChatId, details: { ...item.details } });
  try {
    await saveBranchRef(project.repo_path, id, item.details.tip);
  } catch (e) {
    trashBin.items.remove(id);
    throw e;
  }
  return id;
}

/** 件と控えを取り消す（ブランチを消せずに残ったとき） */
export async function dropBranchItem(trashBin: BranchTrashBin, repo: string, trashId: string): Promise<void> {
  await dropTrashRefs(repo, trashId);
  trashBin.items.remove(trashId);
}

export interface BranchRemoveDeps {
  trashBin: BranchTrashBin;
  withRepoLock: GitApi["withRepoLock"];
  mergeChecks: readonly MergeCheck[];
  events: Pick<WorktreeEvents, "beforeRemove">;
  moveBases: Pick<MoveBases, "assertFree">;
}

/**
 * ワークツリーのないブランチを消す（ゴミ箱の件の ID を返す）。seenTip = 確かめたときの先（違っていれば断る）。取り出している作業場所があれば断る（フォルダのない記録も。先に記録を片付ける）。
 * 消せずに残ったら控えも残さない。ほかが先に消していたら、消えたものとして件と控えを残す（BranchGoneError のときと、残っているか読めないときも、投げるが残す）
 */
export async function removeBranch(deps: BranchRemoveDeps, project: Project, branch: string, seenTip: string | null, byChatId: number | null): Promise<string> {
  const repo = project.repo_path;
  const ref = `refs/heads/${branch}`;
  // GitHub に聞くことがあるので、リポジトリの順番待ちの外で調べる（ゴミ箱の件の名前に使うだけ）
  const loss = lossText({ branch, changes: 0, ...(await mergeFactsOf(project, branch, await shaOf(repo, ref), await listWorktrees(repo, { fresh: true }), deps.mergeChecks)) });
  return deps.withRepoLock(repo, "user", async () => {
    await assertNotHeld(repo, branch);
    const tip = await shaOf(repo, ref);
    if (tip === null) throw new NotFound(`ブランチ「${branch}」が見つかりません`);
    if (tip !== seenTip) throw new Conflict(`確かめたあとで、ブランチ「${branch}」のコミットが変わりました。もう一度確かめてください`);
    await deps.moveBases.assertFree(repo, [ref]);
    // 消すと、追いかけ先の設定も読めなくなる
    await deps.events.beforeRemove({ project, branch, chat_ids: [] });
    const trashId = await saveBranchItem(deps.trashBin, project, { label: `ブランチ ${branch}${loss ? `（${loss}）` : ""}`, byChatId, details: { branch, tip } });
    try {
      await deleteSavedBranch(repo, branch, { trashId, tip }, deps.moveBases);
    } catch (e) {
      const remains = e instanceof BranchGoneError ? null : await branchRemains(repo, branch);
      if (remains) await dropBranchItem(deps.trashBin, repo, trashId);
      if (remains !== false) throw e;
    }
    return trashId;
  });
}
