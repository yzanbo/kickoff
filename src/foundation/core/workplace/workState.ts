// 作業場所のいまの様子（取り出しているブランチ・コミットと、コミットしていない変更・無視しているファイルの中身）の印。作ってから、ほかの誰かが手を入れたかを見分ける
import { carryChanges } from "./carry";
import { hashFiles } from "./carryApply";
import { git, nulList, STATUS_ARGS } from "./git";
import { currentBranch, headSha, repoTop } from "./reads";

/** 同じ様子なら同じ文字。読めなければ null（変わっていないとは言えない） */
export async function workStateOf(dir: string): Promise<string | null> {
  try {
    const top = (await repoTop(dir)) ?? dir;
    // 無視しているフォルダ（node_modules など）は、中を 1 つずつ出さずに「/」で終わる 1 行になる
    const [branch, head, status, changes] = await Promise.all([
      currentBranch(top),
      headSha(top),
      git(top).run(["status", ...STATUS_ARGS, "--untracked-files=all", "--ignored=matching"]),
      carryChanges(top),
    ]);
    const ignored = nulList(status).flatMap((line) => (line.startsWith("! ") && !line.endsWith("/") ? [line.slice(2)] : []));
    return JSON.stringify([branch, head, status, await hashFiles(top, [...changes.files, ...ignored])]);
  } catch {
    return null;
  }
}
