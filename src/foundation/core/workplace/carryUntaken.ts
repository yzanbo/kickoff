// 入れるのに成功しても、移した先のマージの決まり（.gitattributes の merge=ours など）によっては、変更が入らずに移した先の中身のまま残る。
// Git は成功と答え、印も残らないので、入れたあとの中身で見分ける
import { diffNames, unresolvedFiles, type CarriedChanges } from "./carry";
import { git, type Git } from "./git";
import { repoTop } from "./reads";

/** 持っていった変更のうち、移した先の中身のままになったもの（リポジトリの一番上からのパス。ぶつかったファイルは、直すものとして別に挙げるので含めない） */
export async function untakenFiles(dir: string, { sha }: Pick<CarriedChanges, "sha">): Promise<string[]> {
  const top = git((await repoTop(dir)) ?? dir);
  const [carried, differs, changed, unresolved] = await Promise.all([diffNames(top, `${sha}^1`, sha), diffNames(top, "HEAD", sha), diffNames(top, "HEAD"), unresolvedFiles(dir)]);
  const [other, touched] = [new Set(differs), new Set([...changed, ...unresolved])];
  const same = carried.filter((file) => other.has(file) && !touched.has(file));
  const taken = await Promise.all(same.map((file) => alreadyIn(top, sha, file)));
  return same.filter((_, i) => !taken[i]);
}

/** 変更がもう移した先に入っているか（同じ変更がコミット済み・移した先で名前が変わっている）。決まりを見ない合わせ方（git merge-file）で合わせて、移した先と同じになるなら入っている */
async function alreadyIn(top: Git, sha: string, file: string): Promise<boolean> {
  if (!(await top.ok(["cat-file", "-e", `HEAD:${file}`]))) return true;
  try {
    const [here, merged] = await Promise.all([top.run(["cat-file", "blob", `HEAD:${file}`]), top.run(["merge-file", "-p", "--object-id", `HEAD:${file}`, `${sha}^1:${file}`, `${sha}:${file}`])]);
    return here === merged;
  } catch {
    // ぶつかる・文字でないファイル・片方で消した: 入っているとは言えない
    return false;
  }
}
