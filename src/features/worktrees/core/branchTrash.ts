// 消したブランチをゴミ箱から戻す: 戻してよいかの決まり（ワークツリーごと消した件と共通）と、ゴミ箱の種類 "branch"（ブランチだけの件。戻すのはブランチだけで、ワークツリーは作らない）
import type { Project } from "@shared/projects/types";
import type { BranchTrashDetails } from "@shared/trash/types";
import { dropTrashRefs, restoreBranchName, trashRef, type GitApi } from "@/features/git/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { git } from "@/foundation/core/workplace/git";
import { isAncestor, shaOf } from "@/foundation/core/workplace/reads";

/** 戻す件と、いまの同じ名前のブランチ */
export interface RestoreFacts {
  /** branch = ブランチだけの件・worktree = フォルダごとの件（フォルダの中身とブランチの先がそろっていないと戻せない） */
  item: "branch" | "worktree";
  /** 戻すブランチ（ブランチから外れていたら null） */
  branch: string | null;
  /** 控えに入れたコミット（控えがなければ null） */
  saved: string | null;
  /** いま同じ名前のブランチがあれば、その先（なければ null） */
  now: string | null;
  /** いまのブランチが、控えのコミットを含むか */
  contains: boolean;
}

/** create = ブランチを作る・new_name = 新しい名前で作る・as_is = いまのブランチのまま・already = もう戻っている・refuse = 断って控えを残す */
export type RestorePlan = "create" | "new_name" | "as_is" | "already" | "refuse";

/**
 * 戻し方。いまあるブランチの先は、どの答えでも動かさない。
 * 戻し終えると控えを消すので、控えのコミットを含まないブランチがあるときに戻したことにすると、そのコミットがどこからもたどれなくなる
 */
export function restorePlan({ item, branch, saved, now, contains }: RestoreFacts): RestorePlan {
  if (branch === null) return "new_name";
  if (now === null) return "create";
  if (item === "branch") return contains ? "already" : "refuse";
  // 控えのない件はブランチを残して消したもの。先が進んでいても戻す（断ると、コミットしていない変更を取り出せない）
  return saved === null || saved === now ? "as_is" : "refuse";
}

/** 断るときの失敗 */
export const branchTaken = (branch: string) => new Conflict(`同じ名前のブランチ「${branch}」が、別のコミットにあります。そのブランチの名前を変えてから、もう一度戻してください`);

/**
 * 控えに入れたコミット（控えの参照が指すもの。参照がなくても、覚え書きのコミットがまだ残っていればそれ）。どちらもなければ null。
 * 参照を先に見る: 消す直前に先が進んでいたら、参照のほうが新しい
 */
export const savedCommitOf = async (repo: string, trashId: string, noted: string | null): Promise<string | null> =>
  (await shaOf(repo, trashRef(trashId, "branch"))) ?? (noted === null ? null : await shaOf(repo, `${noted}^{commit}`));

/** ブランチだけを戻し、控えの参照を消す（戻した知らせに添える文を返す）。noted は覚え書きのコミット */
export async function restoreBranchOnly(repo: string, trashId: string, branch: string | null, noted: string | null): Promise<string> {
  const saved = await savedCommitOf(repo, trashId, noted);
  if (saved === null) throw new Invalid("ブランチのコミットがもう見つからないので戻せません");
  const now = branch === null ? null : await shaOf(repo, `refs/heads/${branch}`);
  const contains = now !== null && (await isAncestor(repo, saved, now));
  const plan = restorePlan({ item: "branch", branch, saved, now, contains });
  if (plan === "refuse") throw branchTaken(branch!);
  const name = plan === "create" ? branch : plan === "new_name" ? await restoreBranchName(repo, null, saved) : null;
  if (name !== null) await git(repo).run(["branch", name, saved]);
  await dropTrashRefs(repo, trashId);
  return name === null ? `ブランチ「${branch}」は、もう戻っています` : `ブランチ「${name}」を作りました`;
}

/** ゴミ箱に種類 "branch" を登録する（戻す: 控えのコミットからブランチを作り直す。3 日たったら控えの参照を消す） */
export function registerBranchTrash(trashBin: Pick<TrashApi, "registerKind">, deps: { projects: { get(id: number): Project | undefined }; withRepoLock: GitApi["withRepoLock"] }): void {
  const projectOf = (projectId: number | null) => (projectId !== null ? deps.projects.get(projectId) : undefined);
  trashBin.registerKind({
    kind: "branch",
    ownsFiles: true,
    restore: async (item) => {
      const { branch, tip } = item.details as BranchTrashDetails;
      const project = projectOf(item.project_id);
      if (!project) throw new NotFound("ブランチのプロジェクトが見つかりません");
      return deps.withRepoLock(project.repo_path, "user", () => restoreBranchOnly(project.repo_path, item.id, branch, tip));
    },
    purge: async (item) => {
      const project = projectOf(item.project_id);
      if (project) await dropTrashRefs(project.repo_path, item.id);
    },
  });
}
