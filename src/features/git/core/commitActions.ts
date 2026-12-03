// コミットの操作（履歴のコミット・コミットのファイルの右クリック）: チェリーピック・リバート・リセット・ファイルを戻す。表は branches.ts の BRANCH_ACTIONS に広げる
import type { GitBranchAction } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { gitOperation } from "./status";
import { assertNoOperation, assertRefName, DONE, local, runStoppable, type BranchActionRunner } from "./actionKit";
import { assertCommitHash, parentsOf } from "./history";

type CommitActionKind = Extract<GitBranchAction["action"], "cherry_pick" | "revert" | "reset" | "restore_files">;

/**
 * チェリーピック・リバート（途中の操作の間は断る）。マージのコミットは 1 つ目の親を本筋として扱う（-m 1。プルで取り込んだマージを打ち消すときの、いちばんよくある使い方）。
 * 衝突したら止まって衝突したファイルを返す。衝突でない失敗（変更がもう入っていて空になったなど）で途中の操作が残ったら、取りやめて元に戻してから断る
 */
async function pickOrRevert(repo: string, op: "cherry-pick" | "revert", hash: string): Promise<{ conflicts: string[] }> {
  assertCommitHash(hash);
  await assertNoOperation(repo);
  const merge = (await parentsOf(repo, hash)).length > 1;
  try {
    return await runStoppable(repo, [op, ...(op === "revert" ? ["--no-edit"] : []), ...(merge ? ["-m", "1"] : []), hash], git(repo));
  } catch (e) {
    if (await gitOperation(repo)) await git(repo).run([op, "--abort"]).catch(() => undefined);
    if (/is now empty|nothing to commit/.test(String((e as Error).message))) {
      throw new Invalid(op === "cherry-pick" ? "このコミットの変更は、もういまのブランチに入っています" : "打ち消す変更がありません（もう打ち消してあります）");
    }
    throw e;
  }
}

/**
 * ファイルを ref の版にする（索引と作業場所の両方。ref に無い・ref が null なら、そのファイルを管理から外して消す）。
 * 名前を変えたファイルは、画面が新しい名前と元の名前を両方渡す（片方は ref にあって戻り、片方は ref に無くて消える）。
 * 管理していない（未追跡の）ファイルは消さない（git の記録にない中身なので、失うと戻せない）
 */
async function restoreFiles(repo: string, ref: string | null, paths: string[]): Promise<{ conflicts: string[] }> {
  if (paths.length === 0) throw new Invalid("ファイルが選ばれていません");
  for (const p of paths) await workplaceFiles(repo).inside(p);
  if (ref !== null) assertRefName(ref);
  // パスは作業場所から見た形なので「./」を付ける（リポジトリの中のフォルダのプロジェクトでも、そのフォルダから見る）
  const inRef = ref === null ? paths.map(() => false) : await Promise.all(paths.map((p) => git(repo).ok(["cat-file", "-e", `${ref}:./${p}`])));
  const present = paths.filter((_, i) => inRef[i]);
  const missing = paths.filter((_, i) => !inRef[i]);
  if (ref !== null && present.length > 0) await git(repo).run(["restore", `--source=${ref}`, "--staged", "--worktree", "--", ...present]);
  if (missing.length > 0) await git(repo).run(["rm", "-q", "-f", "--ignore-unmatch", "--", ...missing]);
  return DONE;
}

/** コミットの操作の表（BRANCH_ACTIONS に広げる。送るのは同じ POST …/git/branch-action） */
export const COMMIT_ACTIONS: { [A in CommitActionKind]: BranchActionRunner<A> } = {
  cherry_pick: (repo, a) => pickOrRevert(repo, "cherry-pick", a.hash),
  revert: (repo, a) => pickOrRevert(repo, "revert", a.hash),
  // いまのブランチ（ブランチから外れていれば HEAD）を to へ動かす。途中の操作の間は断る（マージの途中を消してしまうため）
  reset: async (repo, a) => {
    assertRefName(a.to);
    await assertNoOperation(repo);
    return local(repo, ["reset", "-q", `--${a.mode}`, a.to]);
  },
  restore_files: (repo, a) => restoreFiles(repo, a.ref, a.paths),
};
