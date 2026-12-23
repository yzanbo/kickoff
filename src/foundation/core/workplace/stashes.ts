// 退避（git stash）を、位置でなくコミットの ID で消す。一覧はリポジトリのすべての作業場所で共有なので、位置（stash@{n}）はいつでもずれる
import { git } from "./git";
import { readStashes } from "./reads";

/** 位置がずれ続けるときにあきらめるまでの回数 */
const DROP_ATTEMPTS = 3;

/** sha の退避を一覧から消し、一覧に残っていないかを返す（ほかの作業場所が足したり消したりしていても、探し直してその退避だけを消す） */
export async function dropStash(dir: string, sha: string): Promise<boolean> {
  let failure: unknown = null;
  for (let attempt = 0; attempt < DROP_ATTEMPTS; attempt++) {
    const found = (await readStashes(dir)).find((s) => s.sha === sha);
    if (!found) return true;
    try {
      if (await dropStashAt(dir, found.ref, sha)) return true;
    } catch (e) {
      // 読んでから消すまでの間に数が減ると、位置が一覧の外になって失敗する。読み直して決める
      failure = e;
    }
  }
  if (failure !== null) throw failure;
  return false;
}

/**
 * 位置 ref（stash@{n}）の退避を消し、消えたのが sha のものかを返す。git は位置でしか消せず、一覧を読んでから消すまでの間に、
 * ほかの作業場所が退避を足す・消すと位置がずれる。違うものを消していたら、一覧に戻す（並びはいちばん上になる）
 */
export async function dropStashAt(dir: string, ref: string, sha: string): Promise<boolean> {
  const out = await git(dir).run(["stash", "drop", ref]);
  const dropped = /\(([0-9a-f]{40,64})\)/.exec(out)?.[1];
  if (dropped === undefined || dropped === sha) return true;
  const message = await git(dir).text(["log", "-1", "--format=%s", dropped]);
  await git(dir).run(["stash", "store", "-m", message, dropped]);
  return false;
}
