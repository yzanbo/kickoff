// ブランチ・タグの操作（履歴の左の一覧・コミットのチップの右クリック）と、途中で止まったマージ・リベースの扱い
import type { GitBranchAction, GitConflictResolution, GitMergePreview, GitOperationAction } from "@shared/git/types";
import { localRef } from "@shared/foundation/worktreeBase";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import type { RemoteGit } from "@/foundation/core/workplace/kit";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { assertBranchName, caseTwinProblem, currentBranch, hasRef, isAncestor, readStashes } from "@/foundation/core/workplace/reads";
import { gitOperation } from "@/foundation/core/workplace/operation";
import { dropStash } from "@/foundation/core/workplace/stashes";
import { branchHolder, otherSpellingHolder, repoTop } from "@/foundation/core/workplace/worktrees";
import { assertNoOperation, assertRefName, conflictedFiles, DONE, local, NETWORK_TIMEOUT, requireTracked, runStoppable, splitRemoteBranch, type AssertDeletable, type BranchActionRunner } from "./actionKit";
import { COMMIT_ACTIONS } from "./commitActions";
import { forcePush } from "./forcePush";
import { pushTo } from "./push";

/** 新しいブランチ名として使えるか（git の決まり。使えなければ理由を投げる）。renaming = 名前を変える元 */
async function assertNewBranchName(repo: string, name: string, renaming?: string): Promise<void> {
  assertRefName(name);
  await assertBranchName(name);
  const twin = await caseTwinProblem(repo, name, { renaming });
  if (twin) throw new Invalid(twin);
  if (await hasRef(repo, `refs/heads/${name}`)) throw new Invalid(`同じ名前のブランチがあります: ${name}`);
}

/**
 * マージ・リベースの前の見込み（いまのブランチと branch を合わせたときに衝突するファイル）。
 * 作業場所は変えない（git merge-tree で、合わせた結果を作業場所の外で作る）。リベースも同じ見込みを使う
 */
export async function mergePreview(repo: string, branch: string): Promise<GitMergePreview> {
  assertRefName(branch);
  if (await isAncestor(repo, branch, "HEAD")) return { up_to_date: true, fast_forward: false, conflicts: [] };
  if (await isAncestor(repo, "HEAD", branch)) return { up_to_date: false, fast_forward: true, conflicts: [] };
  const out = await git(repo).run(["merge-tree", "--write-tree", "--name-only", "--no-messages", "HEAD", branch], { okCodes: [1] });
  // 1 行目は合わせた木、続く行が衝突したファイル（なければ衝突しない）
  const conflicts = [...new Set(out.split("\n").slice(1).filter(Boolean))];
  return { up_to_date: false, fast_forward: false, conflicts };
}

/** 画面の一覧で選んだリモートのブランチ（"origin/main"）の、手元の記録。省いた名前のままだと、手元に同じ名前のブランチがあるとき git が決められない */
const remoteRef = (name: string) => `refs/remotes/${assertRefName(name)}`;

/**
 * マージに渡す名前。完全な名前のままだと、コミットの文が「Merge branch 'refs/heads/x'」になるので、
 * ほかのものに読み違えないいちばん短い名前にする（同じ名前のタグなどがあれば heads/x）。番号などはそのまま
 */
async function mergeName(repo: string, ref: string): Promise<string> {
  if (!ref.startsWith("refs/")) return ref;
  return (await git(repo).text(["rev-parse", "--abbrev-ref=strict", ref])) || ref;
}

/** 大文字・小文字の違う綴りで取り出している作業場所があれば断る（git は断らずに進め、そこの作業ツリーを壊す） */
async function assertNoOtherSpelling(repo: string, branch: string): Promise<void> {
  const holder = await otherSpellingHolder(repo, assertRefName(branch));
  if (holder) throw new Invalid(`ブランチ「${branch}」を、作業場所（${holder.root}）が「${holder.branch}」という綴りで取り出しています。そこで git switch ${branch} を実行してから、やり直してください`);
}

/** ブランチ・タグ・コミットの操作の表（履歴の左の一覧・コミットのチップ・コミットの右クリック。プッシュして PR を作るのは github の POST …/git/pr） */
export const BRANCH_ACTIONS: { [A in GitBranchAction["action"]]: BranchActionRunner<A> } = {
  checkout: async (repo, a) => {
    const holder = await otherSpellingHolder(repo, assertRefName(a.branch));
    // ここが違う綴りで取り出しているだけなら、正しい綴りに直る
    if (holder && holder.root !== (await repoTop(repo))) throw new Invalid(`ブランチ「${a.branch}」は作業場所（${holder.root}）が取り出しているので、ここでは取り出せません`);
    return local(repo, ["switch", "-q", a.branch]);
  },
  checkout_remote: async (repo, a) => {
    await assertNewBranchName(repo, a.name);
    return local(repo, ["switch", "-q", "-c", a.name, "--track", remoteRef(a.remote_branch)]);
  },
  checkout_detached: (repo, a) => local(repo, ["switch", "-q", "--detach", assertRefName(a.ref)]),
  fast_forward: async (repo, a) => {
    const { ref } = await requireTracked(repo, a.branch);
    if ((await currentBranch(repo)) === a.branch) return local(repo, ["merge", "-q", "--ff-only", ref]);
    // いまのブランチでなければ、作業場所を変えずにブランチだけを早送りする（早送りできなければ git が断る）
    await assertNoOtherSpelling(repo, a.branch);
    return local(repo, ["fetch", "-q", ".", `${ref}:refs/heads/${a.branch}`]);
  },
  pull: async (repo, a, net) => {
    const { remote, branch } = (await requireTracked(repo, a.branch)).to;
    if ((await currentBranch(repo)) === a.branch) {
      await assertNoOperation(repo);
      // 分かれていればマージする（衝突したら止まり、変更の画面で解いてもらう）
      return runStoppable(repo, ["pull", "-q", "--no-rebase", "--no-edit", remote, `refs/heads/${branch}`], net);
    }
    // いまのブランチでなければ、取ってきて早送りだけする（分かれていれば git が断る）
    await assertNoOtherSpelling(repo, a.branch);
    await net.run(["fetch", "-q", remote, `refs/heads/${branch}:refs/heads/${a.branch}`]);
    return DONE;
  },
  push: async (repo, a, net) => {
    await pushTo(repo, assertRefName(a.branch), net, a.destination);
    return DONE;
  },
  force_push: forcePush,
  merge: async (repo, a) => {
    assertRefName(a.branch);
    await assertNoOperation(repo);
    return runStoppable(repo, ["merge", "-q", "--no-edit", await mergeName(repo, a.branch)]);
  },
  rebase: async (repo, a) => {
    assertRefName(a.branch);
    await assertNoOperation(repo);
    return runStoppable(repo, ["rebase", "-q", a.branch]);
  },
  create_branch: async (repo, a) => {
    await assertNewBranchName(repo, a.name);
    // リモートのブランチから作っても、それを追いかけない（追いかけると、プッシュした変更が元のブランチに入る）。はじめのプッシュで、同じ名前を追いかける
    return local(repo, a.checkout ? ["switch", "-q", "--no-track", "-c", a.name, assertRefName(a.from)] : ["branch", "--no-track", a.name, assertRefName(a.from)]);
  },
  create_tag: async (repo, a, net) => {
    assertRefName(a.name);
    if (await hasRef(repo, `refs/tags/${a.name}`)) throw new Invalid(`同じ名前のタグがあります: ${a.name}`);
    const message = a.message?.trim();
    await git(repo).run(message ? ["tag", "-a", a.name, "-m", message, assertRefName(a.at)] : ["tag", a.name, assertRefName(a.at)]);
    if (a.push) await net.run(["push", "-q", "origin", `refs/tags/${a.name}`]);
    return DONE;
  },
  set_upstream: (repo, a) => {
    assertRefName(a.branch);
    return local(repo, a.upstream ? ["branch", `--set-upstream-to=${remoteRef(a.upstream)}`, a.branch] : ["branch", "--unset-upstream", a.branch]);
  },
  rename_branch: async (repo, a) => {
    assertRefName(a.branch);
    await assertNewBranchName(repo, a.name, a.branch);
    await assertNoOtherSpelling(repo, a.branch);
    return local(repo, ["branch", "-m", a.branch, a.name]);
  },
  delete_branch: async (repo, a, net, assertDeletable) => {
    assertRefName(a.branch);
    // リモートのブランチも消すなら、手元を消す前に相手を決める（決められなければ、手元も消さずに断る）
    const tracked = a.remote ? await requireTracked(repo, a.branch) : null;
    const holder = await branchHolder(repo, a.branch);
    if (holder) throw new Invalid(`ブランチ「${a.branch}」を作業場所（${holder.root}）が取り出しているので消せません`);
    await assertDeletable([localRef(a.branch), ...(tracked ? [tracked.ref] : [])]);
    await git(repo).run(["branch", a.force ? "-D" : "-d", a.branch]);
    if (tracked) await net.run(["push", "-q", tracked.to.remote, "--delete", `refs/heads/${tracked.to.branch}`]);
    return DONE;
  },
  delete_remote_branch: async (repo, a, net, assertDeletable) => {
    const { remote, branch } = await splitRemoteBranch(repo, assertRefName(a.remote_branch));
    // 消すと、手元の控えも消える
    await assertDeletable([remoteRef(a.remote_branch)]);
    await net.run(["push", "-q", remote, "--delete", `refs/heads/${branch}`]);
    return DONE;
  },
  push_tag: async (_repo, a, net) => {
    await net.run(["push", "-q", "origin", `refs/tags/${assertRefName(a.name)}`]);
    return DONE;
  },
  delete_tag: async (repo, a, net) => {
    await git(repo).run(["tag", "-d", assertRefName(a.name)]);
    if (a.remote) await net.run(["push", "-q", "origin", "--delete", `refs/tags/${a.name}`]);
    return DONE;
  },
  stash_save: async (repo, a) => {
    // 退避するものがなくても git は成功で返すので、退避の数が増えたかで確かめる
    const before = await stashCount(repo);
    const message = a.message?.trim();
    await git(repo).run(["stash", "push", "-q", ...(a.include_untracked ? ["-u"] : []), ...(message ? ["-m", message] : [])]);
    if ((await stashCount(repo)) === before) throw new Invalid("退避する変更がありません");
    return DONE;
  },
  // 戻した変更が作業中の変更とぶつかったら、衝突したファイルを返す（pop でも退避は消えずに残る）。git の stash pop は位置でしか指せないので、戻してから自分で消す
  stash_pop: async (repo, a) => {
    await requireStash(repo, a.hash);
    const done = await runStoppable(repo, ["stash", "apply", "-q", a.hash]);
    if (done.conflicts.length > 0) return done;
    if (!(await dropStash(repo, a.hash).catch(() => false))) throw new Conflict("変更は戻しましたが、退避を消せなかったので、一覧に残っています。もう一度戻すと同じ変更を重ねて入れることになるので、中身を確かめてから「削除」で消してください");
    return done;
  },
  stash_apply: async (repo, a) => {
    await requireStash(repo, a.hash);
    return runStoppable(repo, ["stash", "apply", "-q", a.hash]);
  },
  stash_drop: async (repo, a) => {
    await requireStash(repo, a.hash);
    if (!(await dropStash(repo, a.hash))) throw new Conflict("ほかの作業場所が退避を変えている最中なので、消せませんでした。もう一度やり直してください");
    return DONE;
  },
  ...COMMIT_ACTIONS,
};

/** ブランチ・タグの操作を 1 つ行う。衝突して止まったら、衝突したファイルを返す（止まっていなければ空）。remote に触る操作は remoteGit で */
export function runBranchAction(repo: string, a: GitBranchAction, remoteGit: RemoteGit, assertDeletable: AssertDeletable): Promise<{ conflicts: string[] }> {
  const run = BRANCH_ACTIONS[a.action] as BranchActionRunner<GitBranchAction["action"]>;
  return run(repo, a, remoteGit(repo, { timeout: NETWORK_TIMEOUT }), assertDeletable);
}

/** 画面で選んだ退避が、まだ一覧にあるか（ほかの作業場所が、もう戻した・消したかもしれない） */
async function requireStash(repo: string, hash: string): Promise<void> {
  if (!(await readStashes(repo)).some((s) => s.sha === hash)) throw new Invalid("この退避は、もう一覧にありません");
}

/** 退避の数 */
async function stashCount(repo: string): Promise<number> {
  return (await readStashes(repo).catch(() => [])).length;
}

/** 途中で止まっているマージ・リベースなどを、取りやめる・続ける・飛ばす。続けた先でまた衝突したら、衝突したファイルを返す */
export async function runOperationAction(repo: string, action: GitOperationAction): Promise<{ conflicts: string[] }> {
  const operation = await gitOperation(repo);
  if (!operation) throw new Invalid("途中の操作はありません");
  if (action === "abort") {
    await git(repo).run([operation, "--abort"]);
    return { conflicts: [] };
  }
  if (action === "continue" && (await conflictedFiles(repo)).length > 0) throw new Invalid("まだ衝突しているファイルがあります。解決済みにしてから続けてください");
  if (action === "skip" && operation === "merge") throw new Invalid("マージは飛ばせません");
  // マージを続ける = 解いた中身でマージのコミットを作る（メッセージは git が用意したもの）
  const args = operation === "merge" ? ["commit", "-q", "--no-edit"] : [operation, action === "skip" ? "--skip" : "--continue"];
  return runStoppable(repo, args);
}

/** 衝突したファイルを解く（こちらの中身・取り込む側の中身を使う、またはいまの中身で解決済みにする）。どちらかの中身で消えていれば消す */
export async function resolveConflict(repo: string, file: string, how: GitConflictResolution): Promise<void> {
  await workplaceFiles(repo).inside(file);
  if (how !== "mark") {
    try {
      await git(repo).run(["checkout", `--${how}`, "--", file]);
    } catch (e) {
      // 選んだ側でファイルが消えている（片方で削除）なら、消したことにする
      if (!/does not have (our|their) version/.test(String((e as Error).message))) throw e;
      await git(repo).run(["rm", "-q", "--", file]);
      return;
    }
  }
  await git(repo).run(["add", "-A", "--", file]);
}
