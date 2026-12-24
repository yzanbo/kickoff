// 既定のブランチ（main など）を、手元の Git だけで見分ける
import { git } from "./git";

/** 既定のブランチとみなす名前（リモートの HEAD が指すものと、main・master。HEAD の記録がないリポジトリもあるので、名前でも見る） */
export async function defaultBranchNames(repo: string): Promise<Set<string>> {
  const names = new Set(["main", "master"]);
  for (const line of await git(repo).lines(["for-each-ref", "--format=%(refname)%00%(symref)", "refs/remotes/*/HEAD"])) {
    const [ref = "", target = ""] = line.split("\0");
    const prefix = ref.slice(0, -"HEAD".length);
    if (target.startsWith(prefix)) names.add(target.slice(prefix.length));
  }
  return names;
}

/** コミットが、既定のブランチのどれか（手元かリモートのもの）に含まれているか（Git が失敗したら投げる） */
export async function inDefaultBranch(repo: string, sha: string): Promise<boolean> {
  const refs = [...(await defaultBranchNames(repo))].flatMap((name) => [`refs/heads/${name}`, `refs/remotes/*/${name}`]);
  return (await git(repo).lines(["for-each-ref", "--count=1", `--contains=${sha}`, "--format=%(refname)", ...refs])).length > 0;
}
