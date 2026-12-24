// コミットの操作（履歴のコミット・コミットのファイルの右クリック）: チェリーピック・リバート・リセット・ファイルを戻す・メッセージを書き直す。表は branches.ts の BRANCH_ACTIONS に広げる
import type { GitCommitAction } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { currentBranch } from "@/foundation/core/workplace/reads";
import { gitOperation } from "@/foundation/core/workplace/operation";
import { assertNoOperation, assertRefName, DONE, local, runStoppable, type BranchActionRunner } from "./actionKit";
import { assertCommitHash, parentsOf } from "./history";

/**
 * チェリーピック・リバート（途中の操作の間は断る）。hashes は並びの順に 1 回の git に渡す（チェリーピックは古い順・リバートは新しい順に並べるのは画面）。
 * マージのコミットは 1 つ目の親を本筋として扱う（-m 1。プルで取り込んだマージを打ち消すときの、いちばんよくある使い方）。混ざっていれば全体に -m 1 を付ける（git はマージでないコミットでは見ない）。
 * 衝突したらそこで止まって衝突したファイルを返す（続ける・飛ばすと残りを当てる）。衝突でない失敗（変更がもう入っていて空になったなど）で途中の操作が残ったら、
 * 取りやめて全部を元に戻してから断る
 */
async function pickOrRevert(repo: string, op: "cherry-pick" | "revert", hashes: string[]): Promise<{ conflicts: string[] }> {
  for (const hash of hashes) assertCommitHash(hash);
  if (new Set(hashes).size !== hashes.length) throw new Invalid("同じコミットが 2 回選ばれています");
  await assertNoOperation(repo);
  const parents = await Promise.all(hashes.map((hash) => parentsOf(repo, hash)));
  const merge = parents.some((p) => p.length > 1);
  try {
    return await runStoppable(repo, [op, ...(op === "revert" ? ["--no-edit"] : []), ...(merge ? ["-m", "1"] : []), ...hashes], git(repo));
  } catch (e) {
    if (await gitOperation(repo)) await git(repo).run([op, "--abort"]).catch(() => undefined);
    if (/is now empty|nothing to commit/.test(String((e as Error).message))) throw new Invalid(emptyMessage(op, hashes.length));
    throw e;
  }
}

/** 変更が空になって断るときの文（いくつか選んだときは、どれかが空になって全部を取りやめた） */
function emptyMessage(op: "cherry-pick" | "revert", count: number): string {
  if (count > 1) return op === "cherry-pick" ? "選んだコミットのどれかの変更が、もういまのブランチに入っています（全部を取りやめて元に戻しました）" : "選んだコミットのどれかは、打ち消す変更がありません（全部を取りやめて元に戻しました）";
  return op === "cherry-pick" ? "このコミットの変更は、もういまのブランチに入っています" : "打ち消す変更がありません（もう打ち消してあります）";
}

/**
 * ファイルを ref のときの中身にする（索引と作業場所の両方。ref に無い・ref が null なら、そのファイルを管理から外して消す）。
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

/**
 * いまのブランチの最新のコミットのメッセージを書き直す（古いコミットは書き直さない = 対話式のリベースは置かない）。
 * 画面が見ていたコミット（hash）が HEAD でなくなっていれば断る（開いている間にコミットが増えた）。
 * --only をパスなしで付けると、ステージしたものを入れずに直前のコミットの中身のまま作り直す。--allow-empty は変更のないコミットでも断られないように
 */
async function reword(repo: string, hash: string, message: string): Promise<{ conflicts: string[] }> {
  assertCommitHash(hash);
  if (!message.trim()) throw new Invalid("メッセージを入れてください");
  await assertNoOperation(repo);
  if (!(await currentBranch(repo))) throw new Invalid("ブランチから外れています。メッセージを書き直せるのは、いまのブランチの最新のコミットだけです");
  const head = await git(repo).text(["rev-parse", "HEAD"]);
  if (!head.startsWith(hash.toLowerCase())) throw new Invalid("いまのブランチの最新のコミットではありません（古いコミットのメッセージは書き直せません）");
  return local(repo, ["commit", "-q", "--amend", "--only", "--allow-empty", "-m", message]);
}

/** コミットの操作の表（BRANCH_ACTIONS に広げる。送るのは同じ POST …/git/branch-action） */
export const COMMIT_ACTIONS: { [A in GitCommitAction["action"]]: BranchActionRunner<A> } = {
  cherry_pick: (repo, a) => pickOrRevert(repo, "cherry-pick", a.hashes),
  revert: (repo, a) => pickOrRevert(repo, "revert", a.hashes),
  // いまのブランチ（ブランチから外れていれば HEAD）を to へ動かす。途中の操作の間は断る（マージの途中を消してしまうため）
  reset: async (repo, a) => {
    assertRefName(a.to);
    await assertNoOperation(repo);
    return local(repo, ["reset", "-q", `--${a.mode}`, a.to]);
  },
  restore_files: (repo, a) => restoreFiles(repo, a.ref, a.paths),
  reword: (repo, a) => reword(repo, a.hash, a.message),
};
