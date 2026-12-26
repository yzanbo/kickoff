// ゴミ箱の種類 "worktree": 消したワークツリーをフォルダと git の管理フォルダごと元の場所へ戻す（途中の変更の控えのある前の形の件は、控え refs/kickoff/trash/<id>/ から作り直す。フォルダも変更の控えもない件は、ブランチだけを戻す）・
// 3 日たったら控えを消す（置き場のフォルダはサービスが消す）
import fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "@shared/projects/types";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import type { WorktreeRestoreProgress } from "@shared/worktrees/cleanup";
import type { PurgeOutcome, StoredTrashItem, TrashApi } from "@/features/trash/core/index";
import type { Clock } from "@/foundation/core/clock";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import { git } from "@/foundation/core/workplace/git";
import { shaOf } from "@/foundation/core/workplace/reads";
import { forgetWorktrees, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { dropTrashRefs, trashRef, type GitApi } from "@/features/git/core/index";
import { branchTaken, restoreBranchOnly, restorePlan, savedCommitOf } from "./branchTrash";
import { byPercent, type WorktreeCleanups } from "./cleanup";
import { putBack, storedWorktree } from "./discard";
import type { WorktreeEvents } from "./events";
import type { WorktreeService } from "./service";
import { partialCopyOf } from "./trashCopy";

interface WorktreeTrashDeps {
  projects: { get(id: number): Project | undefined };
  create: WorktreeService["create"];
  /** ブランチを作り直すのを、自動のフェッチとぶつけない */
  withRepoLock: GitApi["withRepoLock"];
  events: Pick<WorktreeEvents, "changed">;
  clock: Pick<Clock, "iso">;
  /** 外付けから Mac 内のゴミ箱へ写している途中か（写し終える前に戻す・消すと写しかけが残るので断る） */
  cleanups: Pick<WorktreeCleanups, "copying">;
  /** 外付けへ写し直している割合を知らせる */
  publish(event: { type: "worktree_restore_progress" } & WorktreeRestoreProgress): void;
}

const DISK_MISSING: PurgeOutcome = { kind: "kept", reason: "disk_missing" };

const exists = (p: string) => fs.lstat(p).then(() => true, () => false);

/**
 * 前の形の件の途中の変更の控え（HEAD を親にしたコミット）を、作り直したワークツリーにコミットしていない変更として戻す
 * （控えの中身を作業ツリーに書き、控えで消えていたファイルを消し、索引は HEAD のままにする）
 */
async function applySnapshot(root: string, snapshot: string): Promise<void> {
  await git(root).run(["checkout", snapshot, "--", "."]);
  const deleted = (await git(root).run(["diff", "--name-only", "--diff-filter=D", "-z", "HEAD", snapshot])).split("\0").filter(Boolean);
  for (const file of deleted) await fs.rm(path.join(root, file), { force: true });
  await git(root).run(["reset", "-q"]);
}

/**
 * 消したブランチを、控えのブランチの先（なければ消したときの HEAD）から作り直す。作ったら true（まだあれば何もしない = false）。
 * 控えがあるのに、同じ名前のブランチが別のコミットにあれば断る（戻すと控えを消すので、控えのコミットがどこからもたどれなくなる。いまあるブランチも動かさない）
 */
async function recreateBranch(repo: string, item: StoredTrashItem, details: WorktreeTrashDetails & { branch: string }): Promise<boolean> {
  const now = await shaOf(repo, `refs/heads/${details.branch}`);
  const saved = details.has_branch_ref ? await savedCommitOf(repo, item.id, details.head) : null;
  const plan = restorePlan({ item: "worktree", branch: details.branch, saved, now, contains: false });
  if (plan === "refuse") throw branchTaken(details.branch);
  if (plan !== "create") return false;
  const from = saved ?? details.head;
  if (!from) throw new Invalid("ワークツリーのブランチの先が分からないので戻せません");
  // 全部 0 は、コミットのないブランチ（git worktree add --orphan）。作るブランチはなく、フォルダを戻せば元どおりになる
  if (/^0+$/.test(from)) return false;
  await git(repo).run(["branch", details.branch, from]);
  return true;
}

/**
 * フォルダごと入れた件を戻す: 元の場所・git の管理フォルダの名前・ブランチが空いているかを確かめ（埋まっていれば何も変えずに 409）、
 * ブランチを消していたら作り直してから、管理フォルダとフォルダを元の場所へ移す（索引・無視しているファイルまで消す前と同じになる）
 */
async function restoreFolder(trashBin: TrashApi, repo: string, item: StoredTrashItem, details: WorktreeTrashDetails, onProgress: (ratio: number) => void): Promise<void> {
  const parts = await storedWorktree(trashBin, item);
  if (await exists(parts.origin)) throw new Conflict(`元の場所に別のフォルダがあります: ${parts.origin}`);
  if (await exists(parts.admin.origin)) throw new Conflict(`git の管理フォルダの名前（${path.basename(parts.admin.origin)}）を別のワークツリーが使っています`);
  const branch = details.branch;
  const holder = branch ? (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === branch) : undefined;
  if (holder) throw new Conflict(`ブランチ ${branch} を別の作業場所（${holder.root}）が取り出しています`);
  const created = branch ? await recreateBranch(repo, item, { ...details, branch }) : false;
  try {
    await putBack(parts, onProgress);
  } catch (e) {
    if (created) await git(repo).maybe(["branch", "-D", branch!]);
    throw e;
  } finally {
    forgetWorktrees(repo);
  }
}

/**
 * ゴミ箱に種類 "worktree" を登録する（戻す: フォルダごと入れた件は元の場所へ移す。前の形の件は、同じ名前のブランチ（なければ控えのブランチの先から作る）で
 * ワークツリーを作り直し、途中の変更を戻す。変更の控えもなければブランチだけを戻す）。中身は自分で戻す（ownsFiles。サービスの「別の名前で戻す」は git の管理フォルダとのつながりが切れるので使わない）
 */
export function registerWorktreeTrash(trashBin: TrashApi, deps: WorktreeTrashDeps): void {
  const projectOf = (projectId: number | null) => (projectId !== null ? deps.projects.get(projectId) : undefined);
  const notCopying = (item: StoredTrashItem) => {
    if (deps.cleanups.copying(item.id)) throw new Conflict("このワークツリーはいまゴミ箱へ移している途中です。移し終えてから、もう一度試してください");
  };
  trashBin.registerKind({
    kind: "worktree",
    ownsFiles: true,
    restore: async (item) => {
      const details = item.details as WorktreeTrashDetails;
      const project = projectOf(item.project_id);
      if (!project) throw new NotFound("ワークツリーのプロジェクトが見つかりません");
      const repo = project.repo_path;
      if (details.has_folder) {
        notCopying(item);
        const origin = item.origin;
        const progress = byPercent((ratio) => {
          if (origin) deps.publish({ type: "worktree_restore_progress", trash_id: item.id, project_id: project.id, path: origin, progress: ratio });
        });
        await restoreFolder(trashBin, repo, item, details, progress);
        await dropTrashRefs(repo, item.id);
        await deps.events.changed();
        return;
      }
      // フォルダがなく、途中の変更の控えもない件は、戻せるのがブランチだけなので、種類 "branch" と同じに戻す
      if (!details.has_changes_ref) return deps.withRepoLock(repo, "user", () => restoreBranchOnly(repo, item.id, details.branch, details.head));
      if (!details.branch) throw new Invalid(`ブランチのないワークツリーは、フォルダが残っていないので戻せません。コミットは、ゴミ箱にある間なら ${details.head ?? "控え"} から取り出せます`);
      await recreateBranch(repo, item, { ...details, branch: details.branch });
      const { worktree: made } = await deps.create(project, details.branch);
      if (made) await applySnapshot(made.root, trashRef(item.id, "changes"));
      await dropTrashRefs(repo, item.id);
      await deps.events.changed();
    },
    // 控えの参照と、打ち切った写しの残りを消す。外付けのディスクに置いた件は、外れていると中身が「ない」ように見え、消せていないのに行だけが消えるので、
    // 消す前と消し終えたあとに、ディスクが見えるかを見る（見えなければ残し、つなぎ直したあとの片付けが消す）
    purge: async (item) => {
      notCopying(item);
      const { place } = item.details as WorktreeTrashDetails;
      if (place && (await missingVolumeOf(place)) !== null) return DISK_MISSING;
      trashBin.items.startPurge(item.id, deps.clock.iso());
      const project = projectOf(item.project_id);
      if (project) await dropTrashRefs(project.repo_path, item.id);
      await fs.rm(partialCopyOf(trashBin, item.id), { recursive: true, force: true });
      if (!place) return;
      const failed = await fs.rm(path.join(place, item.id), { recursive: true, force: true }).then(() => null, (e: unknown) => ({ e }));
      if ((await missingVolumeOf(place)) !== null) return DISK_MISSING;
      if (failed) throw failed.e;
    },
  });
}
