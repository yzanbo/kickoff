// ゴミ箱の控えの参照: どこからも指されなくなるコミットを、Git の参照 refs/kickoff/trash/<ゴミ箱の ID>/… に入れておく
// （参照があるうちは git gc で消えない。戻したとき・3 日たってゴミ箱が片付けるときに消す）。
// ワークツリーを消すとき（worktrees）とリセットで外れたコミット（resetTrash.ts）が同じ形で使う
import { git } from "@/foundation/core/workplace/git";

/** 控えの参照の頭（ゴミ箱の ID ごとに、ブランチの先 branch と、前の形のワークツリーの件の途中の変更 changes） */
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
