// ゴミ箱の種類 "worktree": 消したワークツリーをフォルダと git の管理フォルダごと元の場所へ戻す（前の形の件は控え refs/kickoff/trash/<id>/ から作り直す）・
// 3 日たったら控えを消す（置き場のフォルダはサービスが消す）
import fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "@shared/projects/types";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { StoredTrashItem, TrashApi } from "@/features/trash/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { hasRef } from "@/foundation/core/workplace/reads";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { applySnapshot, dropTrashRefs, trashRef } from "./backup";
import { putBack } from "./discard";
import type { WorktreeEvents } from "./events";
import type { WorktreeService } from "./service";

interface WorktreeTrashDeps {
  projects: { get(id: number): Project | undefined };
  create: WorktreeService["create"];
  events: Pick<WorktreeEvents, "changed">;
}

const exists = (p: string) => fs.lstat(p).then(() => true, () => false);

/** 消したブランチを、控えのブランチの先（なければ消したときの HEAD）から作り直す。作ったら true（まだあれば何もしない = false） */
async function recreateBranch(repo: string, item: StoredTrashItem, details: WorktreeTrashDetails & { branch: string }): Promise<boolean> {
  if (await hasRef(repo, `refs/heads/${details.branch}`)) return false;
  const from = details.has_branch_ref ? trashRef(item.id, "branch") : details.head;
  if (!from) throw new Invalid("ワークツリーのブランチの先が分からないので戻せません");
  await git(repo).run(["branch", details.branch, from]);
  return true;
}

/**
 * フォルダごと入れた件を戻す: 元の場所・git の管理フォルダの名前・ブランチが空いているかを確かめ（埋まっていれば何も変えずに 409）、
 * ブランチを消していたら作り直してから、管理フォルダとフォルダを元の場所へ移す（索引・無視しているファイルまで消す前と同じになる）
 */
async function restoreFolder(trashBin: TrashApi, repo: string, item: StoredTrashItem, details: WorktreeTrashDetails): Promise<void> {
  const stored = await trashBin.storedOf(item);
  const [admin] = stored.companions;
  if (!item.origin || !stored.item || !admin) throw new NotFound("ゴミ箱の中にワークツリーのフォルダが見つかりません");
  if (await exists(item.origin)) throw new Conflict(`元の場所に別のフォルダがあります: ${item.origin}`);
  if (await exists(admin.origin)) throw new Conflict(`git の管理フォルダの名前（${path.basename(admin.origin)}）を別のワークツリーが使っています`);
  const branch = details.branch;
  const holder = branch ? (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === branch) : undefined;
  if (holder) throw new Conflict(`ブランチ ${branch} を別の作業場所（${holder.root}）が取り出しています`);
  const created = branch ? await recreateBranch(repo, item, { ...details, branch }) : false;
  try {
    await putBack(trashBin, item);
  } catch (e) {
    if (created) await git(repo).maybe(["branch", "-D", branch!]);
    throw e;
  } finally {
    forgetWorktrees(repo);
  }
}

/**
 * ゴミ箱に種類 "worktree" を登録する（戻す: フォルダごと入れた件は元の場所へ移す。前の形の件は、同じ名前のブランチ（なければ控えのブランチの先から作る）で
 * ワークツリーを作り直し、途中の変更を戻す）。中身は自分で戻す（ownsFiles。サービスの「別の名前で戻す」は git の管理フォルダとのつながりが切れるので使わない）
 */
export function registerWorktreeTrash(trashBin: TrashApi, deps: WorktreeTrashDeps): void {
  const projectOf = (projectId: number | null) => (projectId !== null ? deps.projects.get(projectId) : undefined);
  trashBin.registerKind({
    kind: "worktree",
    ownsFiles: true,
    restore: async (item) => {
      const details = item.details as WorktreeTrashDetails;
      const project = projectOf(item.project_id);
      if (!project) throw new NotFound("ワークツリーのプロジェクトが見つかりません");
      const repo = project.repo_path;
      if (details.has_folder) {
        await restoreFolder(trashBin, repo, item, details);
        await dropTrashRefs(repo, item.id);
        await deps.events.changed();
        return;
      }
      if (!details.branch) throw new Invalid("ブランチのないワークツリーは戻せません");
      await recreateBranch(repo, item, { ...details, branch: details.branch });
      const { worktree: made } = await deps.create(project, details.branch);
      if (made && details.has_changes_ref) await applySnapshot(made.root, trashRef(item.id, "changes"));
      await dropTrashRefs(repo, item.id);
      await deps.events.changed();
    },
    // 3 日たったら控えの参照を消す
    purge: async (item) => {
      const project = projectOf(item.project_id);
      if (project) await dropTrashRefs(project.repo_path, item.id);
    },
  });
}
