// 作業場所のいまの様子（コミットと、コミットしていない変更の中身）の印。作ってから、ほかの誰かが手を入れたかを見分ける
import { carryChanges } from "./carry";
import { hashFiles } from "./carryApply";
import { git } from "./git";
import { headSha, repoTop } from "./reads";

/** 同じ様子なら同じ文字。読めなければ null（変わっていないとは言えない） */
export async function workStateOf(dir: string): Promise<string | null> {
  try {
    const top = (await repoTop(dir)) ?? dir;
    const [head, status, changes] = await Promise.all([headSha(top), git(top).run(["status", "--porcelain=v2", "-z", "--untracked-files=all"]), carryChanges(top)]);
    return JSON.stringify([head, status, await hashFiles(top, changes.files)]);
  } catch {
    return null;
  }
}
