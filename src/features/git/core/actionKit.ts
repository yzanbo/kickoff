// ブランチの操作（branches.ts・forcePush.ts）とコミットの操作（commitActions.ts）が共に使う部品: 名前・追いかけ先の確かめ・途中の操作の確かめ・衝突で止まる操作の動かし方
import { remoteOfRef, type Tracking } from "@shared/foundation/tracking";
import type { GitBranchAction, GitLostCommits } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git, type Git } from "@/foundation/core/workplace/git";
import { listRemotes, trackingOf } from "@/foundation/core/workplace/reads";
import { gitOperation } from "@/foundation/core/workplace/operation";

/** ネットワークを使う操作（プッシュ・プル・フェッチ）の待ち時間 */
export const NETWORK_TIMEOUT = 120_000;

/** 衝突しているファイル（リポジトリの一番上から見たパス。プロジェクトがリポジトリの中のフォルダでも、外の衝突も数える） */
export async function conflictedFiles(repo: string): Promise<string[]> {
  return (await git(repo).run(["diff", "--name-only", "--diff-filter=U"])).split("\n").filter(Boolean);
}

/**
 * 衝突で止まることのある操作（マージ・リベース・プル・チェリーピック・リバート・続ける）を、エディタを開かずに動かす（コミットのメッセージは git が用意したもの）。
 * 失敗しても衝突したファイルがあれば、止まったとしてそのファイルを返す（衝突でない失敗は、git の説明のまま投げる）
 */
export async function runStoppable(repo: string, args: string[], run: Git = git(repo, { timeout: NETWORK_TIMEOUT })): Promise<{ conflicts: string[] }> {
  try {
    await run.run(args, { env: { GIT_EDITOR: "true" } });
  } catch (e) {
    const conflicts = await conflictedFiles(repo);
    if (conflicts.length === 0) throw e;
    return { conflicts };
  }
  return { conflicts: await conflictedFiles(repo) };
}

/**
 * ブランチの追いかけ先と、その手元の記録（refs/remotes/…。フェッチの設定によっては、リモートの名前と違う所に置かれる）。
 * リモートから消えた・手元に記録がないなら、中身を確かめられないので、追いかけ先がないのと同じ null。
 * 短くした名前（rev-parse --abbrev-ref）は使わない: 手元に「origin/main」という名前のブランチがあると「remotes/origin/main」になる
 */
export async function trackedRefOf(repo: string, branch: string): Promise<{ to: Tracking; ref: string } | null> {
  const to = await trackingOf(repo, assertRefName(branch));
  if (!to || to.gone) return null;
  const ref = (await git(repo).maybe(["rev-parse", "--symbolic-full-name", `${branch}@{upstream}`])).trim();
  return ref.startsWith("refs/remotes/") ? { to, ref } : null;
}

/** 追いかけ先と手元の記録（なければ断る） */
export async function requireTracked(repo: string, branch: string): Promise<{ to: Tracking; ref: string }> {
  const tracked = await trackedRefOf(repo, branch);
  if (!tracked) throw new Invalid(`${branch} は追いかけているリモートのブランチがありません`);
  return tracked;
}

/** "origin/feature/x" をリモートと、その中のブランチ名に分ける（リモートの一覧から長いものを先に当てる） */
export async function splitRemoteBranch(repo: string, remoteBranch: string): Promise<{ remote: string; branch: string }> {
  const remote = remoteOfRef(remoteBranch, await listRemotes(repo));
  if (!remote) throw new Invalid(`リモートのブランチではありません: ${remoteBranch}`);
  return { remote, branch: remoteBranch.slice(remote.length + 1) };
}

/** オプションと取り違える名前（「-」で始まる）を断る */
export function assertRefName(name: string): string {
  if (!name || name.startsWith("-")) throw new Invalid(`名前に使えません: ${name}`);
  return name;
}

/** 途中の操作がないことを確かめる（マージ中に別のマージ・チェリーピック・リセットを始めない） */
export async function assertNoOperation(repo: string): Promise<void> {
  if (await gitOperation(repo)) throw new Invalid("マージ・リベースの途中です。ツールパネルの変更で、取りやめるか続けるかを決めてから操作してください");
}

/** 確かめのダイアログに並べる消えるコミットの数（数は全部を数える） */
const LOST_SHOWN = 10;

/** range（git rev-list の範囲）のコミットの数と、新しい方から LOST_SHOWN 件の件名（強制プッシュ・リセットで消えるコミットの見込み） */
export async function readLost(repo: string, range: string[]): Promise<GitLostCommits> {
  const [count, log] = await Promise.all([git(repo).text(["rev-list", "--count", ...range]), git(repo).run(["log", `--max-count=${LOST_SHOWN}`, "--format=%H%x00%s", ...range])]);
  const lostCommits = log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash = "", subject = ""] = line.split("\0");
      return { hash, subject };
    });
  return { lost: Number(count) || 0, lost_commits: lostCommits };
}

/** 衝突せずに終わった */
export const DONE = Object.freeze({ conflicts: [] as string[] });

/** 消すブランチ（完全な名前）を、消してよいか確かめる（だめなら投げる）。間に予約が入らないよう、消す命令のすぐ前に呼ぶ */
export type AssertDeletable = (refs: readonly string[]) => Promise<void>;

/** ブランチの操作 1 つ（net は remote に触る git。衝突して止まったら衝突したファイルを返す） */
export type BranchActionRunner<A extends GitBranchAction["action"]> = (repo: string, a: Extract<GitBranchAction, { action: A }>, net: Git, assertDeletable: AssertDeletable) => Promise<{ conflicts: string[] }>;

/** remote に触らない git の操作をして、衝突なしで終える */
export const local = async (repo: string, args: string[]) => {
  await git(repo).run(args);
  return DONE;
};
