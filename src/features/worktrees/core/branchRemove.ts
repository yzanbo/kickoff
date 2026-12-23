// 控えに入れたブランチを消す（ワークツリーごと消すとき・フォルダのない記録を片付けるときに同じものを使う）
import { errorMessage } from "@shared/foundation/errors";
import { Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { saveBranchRef } from "@/features/git/core/index";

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
      `ブランチ「${branch}」は消えましたが、ゴミ箱の控えを合わせられませんでした（${reason}）。` +
        (sha ? `消えた先のコミットは ${sha} です（git branch ${branch} ${sha} で戻せます）` : "ゴミ箱から戻すと、片付け始めたときのコミットに戻ります"),
    );
  }
}

/** `git branch -D` の出力の、消した先のコミット（「Deleted branch feat (was <番号>).」。読めなければ null） */
export const deletedTipOf = (out: string): string | null => /\(was ([0-9a-f]{40,64})\)/.exec(out)?.[1] ?? null;

/**
 * 先を控え（saved）に入れたブランチを消す。控えてから消すまでの間に先が進んでいたら、控えを消えた先に直す（消した直後なので、コミットはまだ残っている）。
 * 取り出している作業場所やリベースの途中があれば、git が断る（ふつうの失敗 = ブランチは残っている）。ブランチが消えたあとの失敗だけ BranchGoneError
 */
export async function deleteSavedBranch(repo: string, branch: string, saved: { trashId: string; tip: string }): Promise<void> {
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
