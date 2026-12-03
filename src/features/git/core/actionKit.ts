// ブランチの操作（branches.ts）とコミットの操作（commitActions.ts）が共に使う部品: 名前の確かめ・途中の操作の確かめ・衝突で止まる操作の動かし方
import type { GitBranchAction } from "@shared/git/types";
import { Invalid } from "@/foundation/core/errors";
import { git, type Git } from "@/foundation/core/workplace/git";
import { gitOperation } from "./status";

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

/** オプションと取り違える名前（「-」で始まる）を断る */
export function assertRefName(name: string): string {
  if (!name || name.startsWith("-")) throw new Invalid(`名前に使えません: ${name}`);
  return name;
}

/** 途中の操作がないことを確かめる（マージ中に別のマージ・チェリーピック・リセットを始めない） */
export async function assertNoOperation(repo: string): Promise<void> {
  if (await gitOperation(repo)) throw new Invalid("マージ・リベースの途中です。ツールパネルの変更で、取りやめるか続けるかを決めてから操作してください");
}

/** 衝突せずに終わった */
export const DONE = Object.freeze({ conflicts: [] as string[] });

/** ブランチの操作 1 つ（net は remote に触る git。衝突して止まったら衝突したファイルを返す） */
export type BranchActionRunner<A extends GitBranchAction["action"]> = (repo: string, a: Extract<GitBranchAction, { action: A }>, net: Git) => Promise<{ conflicts: string[] }>;

/** remote に触らない git の操作をして、衝突なしで終える */
export const local = async (repo: string, args: string[]) => {
  await git(repo).run(args);
  return DONE;
};
