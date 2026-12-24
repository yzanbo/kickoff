// PR の最後のコミット（ブランチが消えたあとは、ふつうのフェッチでは手元に入らない）
import { literalUrl, type Git } from "@/foundation/core/workplace/git";
import { shaOf } from "@/foundation/core/workplace/reads";

/** そのコミットが手元にあるか */
export const hasCommit = async (repo: string, sha: string): Promise<boolean> => (await shaOf(repo, `${sha}^{commit}`)) !== null;

/** PR の最後のコミットを取り寄せる（調べるためだけなので、参照も FETCH_HEAD も残さない） */
export const fetchPullHead = (net: Pick<Git, "run">, url: string, number: number): Promise<string> =>
  net.run([...literalUrl(url), "fetch", "-q", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--no-auto-maintenance", url, `refs/pull/${number}/head`]);
