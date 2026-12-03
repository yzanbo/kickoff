// ワークツリーを消すときの控え: ブランチの先（取り込んでいないコミット）を Git の参照 refs/kickoff/trash/<ゴミ箱の ID>/branch に入れておく
// （フォルダはゴミ箱に移るが、ブランチを消すとコミットがどこからも指されなくなるため。3 日たったらゴミ箱の片付けで消す）。
// 前の形の件（フォルダを持たない）の途中の変更 changes は、作り直したワークツリーへ戻す applySnapshot だけが読む
import fs from "node:fs/promises";
import path from "node:path";
import { git } from "@/foundation/core/workplace/git";

/** 控えの参照の頭（ゴミ箱の ID ごとに、ブランチの先 branch と途中の変更 changes） */
const TRASH_REF_PREFIX = "refs/kickoff/trash";

/** ゴミ箱の ID の控えの参照 */
export const trashRef = (id: string, part: "branch" | "changes") => `${TRASH_REF_PREFIX}/${id}/${part}`;

/** ブランチの先の控えの参照を作る（null なら何もしない） */
export async function saveBranchRef(repo: string, id: string, tip: string | null): Promise<void> {
  if (tip) await git(repo).run(["update-ref", trashRef(id, "branch"), tip]);
}

/** 控えの参照を消す（もうなければ何もしない） */
export async function dropTrashRefs(repo: string, id: string): Promise<void> {
  for (const part of ["branch", "changes"] as const) await git(repo).maybe(["update-ref", "-d", trashRef(id, part)]);
}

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
