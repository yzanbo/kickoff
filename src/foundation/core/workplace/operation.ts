// 途中で止まっている Git の操作（マージ・リベースなど）
import fs from "node:fs";
import path from "node:path";
import type { GitOperation } from "@shared/foundation/gitOperation";
import { git } from "./git";

/** 途中の操作と、それがあるときにできる印のファイル（.git の中。ワークツリーなら、そのワークツリーの分） */
const OPERATION_MARKS: [GitOperation, string][] = [
  ["rebase", "rebase-merge"],
  ["rebase", "rebase-apply"],
  ["merge", "MERGE_HEAD"],
  ["cherry-pick", "CHERRY_PICK_HEAD"],
  ["revert", "REVERT_HEAD"],
];

/** 途中で止まっている操作（マージ・リベースなどで衝突して止まっているもの。なければ null） */
export async function gitOperation(repo: string): Promise<GitOperation | null> {
  const out = await git(repo).run(["rev-parse", ...OPERATION_MARKS.flatMap(([, mark]) => ["--git-path", mark])]);
  const paths = out.split("\n").filter(Boolean);
  for (const [i, [operation]] of OPERATION_MARKS.entries()) {
    const mark = paths[i];
    if (mark && fs.existsSync(path.resolve(repo, mark))) return operation;
  }
  return null;
}
