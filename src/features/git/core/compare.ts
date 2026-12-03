// 比べる（履歴のコミットと、いまの作業場所・もう 1 つのコミットとの違い）
import type { GitCompare, GitDiff } from "@shared/git/types";
import { git, nulList } from "@/foundation/core/workplace/git";
import { workplaceFiles } from "@/foundation/core/files/folderFiles";
import { assertCommitHash, parseNameStatus } from "./history";
import { toGitDiff, untrackedDiff } from "./changes";

/** 比べる両端の git diff の引数（to が null なら作業場所。ステージした変更もしていない変更も入る） */
function sides(from: string, to: string | null): string[] {
  assertCommitHash(from);
  if (to === null) return [from];
  assertCommitHash(to);
  return [from, to];
}

/**
 * from から to までに違うファイル（to が null ならいまの作業場所との違い）。プロジェクトのフォルダの中だけを、そのフォルダから見たパスで（--relative）。
 * 作業場所と比べるときは、未追跡のファイル（.gitignore で外したものは除く）も足したファイルとして並べる（いまの手元にあるものを全部比べるため。git diff は未追跡を出さない）
 */
export async function gitCompare(repo: string, from: string, to: string | null): Promise<GitCompare> {
  const files = parseNameStatus(await git(repo).run(["diff", "--name-status", "--relative", "-M", "-z", ...sides(from, to)]));
  if (to === null) {
    const untracked = nulList(await git(repo).run(["ls-files", "--others", "--exclude-standard", "-z"]));
    files.push(...untracked.map((path) => ({ path, kind: "U" as const })));
  }
  return { files };
}

/** 比べたときの 1 つのファイルの差分（oldPath は名前を変えたときの元のパス。作業場所と比べるときの未追跡のファイルは、すべて追加の差分） */
export async function gitCompareDiff(repo: string, from: string, to: string | null, file: string, oldPath?: string): Promise<GitDiff> {
  const range = sides(from, to);
  await workplaceFiles(repo).inside(file);
  if (oldPath) await workplaceFiles(repo).inside(oldPath);
  const paths = oldPath ? ["--", oldPath, file] : ["--", file];
  const diff = await git(repo).run(["diff", "--no-color", "--no-ext-diff", "--relative", "-M", ...range, ...paths]);
  return toGitDiff(to === null && !diff ? await untrackedDiff(repo, file) : diff);
}
