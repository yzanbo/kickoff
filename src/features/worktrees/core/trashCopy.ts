// 外付けのディスクのワークツリー: すぐ済ませる手順で隣の隠しフォルダ（.kickoff-trash）へ移した件を、後片付けで Mac 内のゴミ箱へ写す。
// 写し終えるまでは覚え書きの place が隠しフォルダを指したまま（戻す・消すはそちらを見る）なので、途中で止まっても中身は失わない
import fs from "node:fs/promises";
import path from "node:path";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { TrashApi } from "@/features/trash/core/index";
import { copyTree, ratioProgress } from "@/foundation/core/files/copyTree";
import { isDirectory } from "@/foundation/core/system/paths";
import { listWorktrees, worktreeRootFor } from "@/foundation/core/workplace/worktrees";
import { EXTERNAL_TRASH_DIR } from "./discard";

/** 写している途中の入れ物の名前の後ろ（ゴミ箱の ID の形でなくなるので、ゴミ箱の取り込みが拾わない） */
const PARTIAL_SUFFIX = ".copying";

/** 写している途中の入れ物（ゴミ箱の件を本当に消すときに、打ち切った写しの残りも消す） */
export const partialCopyOf = (trashBin: TrashApi, id: string) => path.join(trashBin.dirOf("worktree"), `${id}${PARTIAL_SUFFIX}`);

/** 外付けの隠しフォルダがありうる場所（新しいワークツリーの置き場と、いまあるワークツリーの隣）。リポジトリを読めないプロジェクトは飛ばす */
export async function externalPlacesOf(projects: readonly { repo_path: string }[]): Promise<string[]> {
  const found = await Promise.all(
    projects.map(async ({ repo_path }) => {
      const roots = await Promise.all([worktreeRootFor(repo_path, "x"), listWorktrees(repo_path, { fresh: true }).then((all) => all.map((w) => w.root))]).catch(() => []);
      return roots.flat().map((root) => path.join(path.dirname(root), EXTERNAL_TRASH_DIR));
    }),
  );
  return [...new Set(found.flat())];
}

/** まだ外付けの隠しフォルダにある件か */
export const awaitingCopy = (details: WorktreeTrashDetails) => Boolean(details.has_folder && details.place);

/**
 * ゴミ箱の件を外付けの隠しフォルダから Mac 内のゴミ箱へ写す: 途中の入れ物へ写し → 名前を変えて置き場へ → 覚え書きの place を外す → 隠しフォルダの分を消す。
 * 前に打ち切った写しの残り（途中の入れ物）は、隠しフォルダにある元から写し直す。置き場にあるものは、写し終えて名前を変えたものなので消さない
 * （覚え書きだけが前の時点に戻ったとき = DB を控えに戻したときは、隠しフォルダにはもう元がなく、置き場の中身がただ 1 つ）。
 * もう無い件（戻した・消した）・もう写した件は何もしない
 */
export async function copyIntoTrash(trashBin: TrashApi, id: string, progress: (ratio: number) => void): Promise<void> {
  const item = trashBin.items.get(id);
  if (!item || item.kind !== "worktree") return;
  const details = item.details as WorktreeTrashDetails;
  const from = details.place;
  if (!awaitingCopy(details) || !from) return;
  const source = path.join(from, id);
  const dest = path.join(trashBin.dirOf("worktree"), id);
  const partial = partialCopyOf(trashBin, id);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.rm(partial, { recursive: true, force: true });
  if (!(await isDirectory(dest))) {
    await copyTree(source, partial, ratioProgress(progress));
    await fs.rename(partial, dest);
  }
  trashBin.items.setDetails(id, { ...details, place: null, kept_reason: undefined, tried_at: undefined });
  // 写し終えたあとの消し残しは中身を失わないので、失敗しても後片付けは済んだことにする
  await fs.rm(source, { recursive: true, force: true }).catch(() => {});
  await fs.rmdir(from).catch(() => {});
}
