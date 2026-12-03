// ワークツリーを消すときの控え: ブランチの先（取り込んでいないコミット）を Git の参照（git の trashRefs）に入れておく
// （フォルダはゴミ箱に移るが、ブランチを消すとコミットがどこからも指されなくなるため。3 日たったらゴミ箱の片付けで消す）。
// 前の形の件（フォルダを持たない）の途中の変更 changes は、作り直したワークツリーへ戻す applySnapshot だけが読む
import fs from "node:fs/promises";
import path from "node:path";
import { git } from "@/foundation/core/workplace/git";

/**
 * 前の形の件の途中の変更の控え（HEAD を親にしたコミット）を、作り直したワークツリーにコミットしていない変更として戻す
 * （控えの中身を作業ツリーに書き、控えで消えていたファイルを消し、索引は HEAD のままにする）
 */
export async function applySnapshot(root: string, snapshot: string): Promise<void> {
  await git(root).run(["checkout", snapshot, "--", "."]);
  const deleted = (await git(root).run(["diff", "--name-only", "--diff-filter=D", "-z", "HEAD", snapshot])).split("\0").filter(Boolean);
  for (const file of deleted) await fs.rm(path.join(root, file), { force: true });
  await git(root).run(["reset", "-q"]);
}
