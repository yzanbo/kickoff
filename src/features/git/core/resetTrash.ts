// リセットで外れるコミット（どのブランチからもたどれなくなるもの）の見込みと、外れたコミットを Kickoff のゴミ箱に 3 日残すこと（種類 reset_commits）。
// 控えはワークツリーを消すときと同じ参照（trashRefs.ts）。戻すと、そのコミットを指すブランチを作り直す
import type { GitResetPreview } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import type { ResetCommitsTrashDetails } from "@shared/trash/types";
import type { TrashApi } from "@/features/trash/core/index";
import { Invalid, NotFound } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { currentBranch, hasRef, isAncestor } from "@/foundation/core/workplace/reads";
import { assertRefName, readLost } from "./actionKit";
import { dropTrashRefs, saveTrashRefs, trashRef } from "./trashRefs";

/** 戻すときに作るブランチの名前を探す数（「x-restored」「x-restored-2」…） */
const NAME_TRIES = 100;

/**
 * head から to へリセットしたときに外れるコミット: head からたどれて、to からも、ほかの手元のブランチ・リモートのブランチ・タグからもたどれないもの。
 * いまのブランチ（branch）は head を指していて全部たどれてしまうので除く（--exclude は直後の --branches だけに効き、名前は refs/heads/ を省いた形）
 */
async function lostBetween(repo: string, head: string, to: string, branch: string | null): Promise<GitResetPreview> {
  return readLost(repo, [head, "--not", to, ...(branch ? [`--exclude=${branch}`] : []), "--branches", "--remotes", "--tags", "--"]);
}

/** リセットの前の見込み（いまの HEAD から to へ。確かめの窓に添える） */
export async function resetPreview(repo: string, to: string): Promise<GitResetPreview> {
  assertRefName(to);
  return lostBetween(repo, "HEAD", to, await currentBranch(repo));
}

/** ゴミ箱の一覧に出す名前（「リセットで外れたコミット（main・3 件）」。ブランチから外れていたならブランチの名前は出さない） */
export const resetTrashLabel = (branch: string | null, count: number) => `リセットで外れたコミット（${branch ? `${branch}・` : ""}${count} 件）`;

/**
 * リセットして（run）、外れるコミットがあれば Kickoff のゴミ箱に入れる。控えの参照はリセットの前に作り、リセットが失敗したら控えと項目を取り消す
 * （リセットのあとに参照を作ると、作れなかったときにコミットが reflog にしか残らないため）。外れるものがなければゴミ箱に入れない
 */
export async function resetIntoTrash<R>(
  trash: Pick<TrashApi, "addRecord" | "items">,
  project: Project,
  repo: string,
  to: string,
  run: () => Promise<R>,
): Promise<R & { trashed: { trash_id: string; label: string } | null }> {
  assertRefName(to);
  const [head, branch] = await Promise.all([git(repo).text(["rev-parse", "HEAD"]), currentBranch(repo)]);
  const { lost } = await lostBetween(repo, head, to, branch);
  if (lost === 0) return { ...(await run()), trashed: null };
  const label = resetTrashLabel(branch, lost);
  const details: ResetCommitsTrashDetails = { branch, head };
  const item = trash.addRecord({ project_id: project.id, kind: "reset_commits", label, details: { ...details } });
  try {
    await saveTrashRefs(repo, item.id, { branch: head, changes: null });
    return { ...(await run()), trashed: { trash_id: item.id, label } };
  } catch (e) {
    await dropTrashRefs(repo, item.id);
    trash.items.remove(item.id);
    throw e;
  }
}

/**
 * 戻すときに作るブランチの名前。元のブランチの名前が空いていればその名前、もうあって外れたコミットを含んでいれば作らない（null）、
 * 含んでいなければ（リセットしたまま）「x-restored」「x-restored-2」…の空いている名前（元のブランチは動かさない: リセットのあとに積んだコミットを消さないため）。
 * ブランチから外れていたなら「restored-<短い番号>」から
 */
async function restoreBranchName(repo: string, branch: string | null, head: string): Promise<string | null> {
  if (branch && !(await hasRef(repo, `refs/heads/${branch}`))) return branch;
  if (branch && (await isAncestor(repo, head, `refs/heads/${branch}`))) return null;
  const base = branch ? `${branch}-restored` : `restored-${head.slice(0, 7)}`;
  for (let n = 1; n <= NAME_TRIES; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!(await hasRef(repo, `refs/heads/${name}`))) return name;
  }
  throw new Invalid(`作り直すブランチの名前が見つかりません（${base} が使われています）`);
}

interface ResetTrashDeps {
  projects: { get(id: number): Project | undefined };
  /** ブランチを作るのはリポジトリの鍵の中で（ほかの操作とぶつけない） */
  withRepoLock<T>(dir: string, run: () => Promise<T>): Promise<T>;
}

/** ゴミ箱に種類 "reset_commits" を登録する（戻す: 外れたコミットを指すブランチを作り直す。3 日たったら控えの参照を消す） */
export function registerResetTrash(trash: Pick<TrashApi, "registerKind">, deps: ResetTrashDeps): void {
  const projectOf = (projectId: number | null) => (projectId !== null ? deps.projects.get(projectId) : undefined);
  trash.registerKind({
    kind: "reset_commits",
    restore: async (item) => {
      const details = item.details as ResetCommitsTrashDetails;
      const project = projectOf(item.project_id);
      if (!project) throw new NotFound("リセットしたプロジェクトが見つかりません");
      const repo = project.repo_path;
      return deps.withRepoLock(repo, async () => {
        const ref = trashRef(item.id, "branch");
        // 控えの参照が消えていても、コミットが残っていれば戻す
        const from = (await hasRef(repo, ref)) ? ref : (await git(repo).ok(["cat-file", "-e", `${details.head}^{commit}`])) ? details.head : null;
        if (!from) throw new Invalid("外れたコミットがもう見つからないので戻せません");
        const name = await restoreBranchName(repo, details.branch, details.head);
        if (name) await git(repo).run(["branch", name, from]);
        await dropTrashRefs(repo, item.id);
        return name ? `ブランチ「${name}」を作りました` : `「${details.branch}」にもう入っています`;
      });
    },
    purge: async (item) => {
      const project = projectOf(item.project_id);
      if (project) await dropTrashRefs(project.repo_path, item.id);
    },
  });
}
