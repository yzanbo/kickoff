// 全変更: プロジェクトの作業場所（本体・ワークツリー）ごとに残っているもの（コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット）を数える。
// 数え方はワークツリーを消す前の確かめと同じ leftoversOf。全部のプロジェクトを初めにまとめて数えるので、同時に流す git をこの機能の中で絞る
import { isUsableWorktree, type GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { AllChanges, ProjectChanges } from "@shared/worktrees/types";
import { errorMessage } from "@shared/foundation/errors";
import { hasRemoteIn, leftoversOf } from "./inspect";

/** 同時に流す仕事（作業場所 1 つの数え・プロジェクト 1 つの一覧）の数。1 つの仕事の中の git は 1 つずつなので、同時に動く git もこの数まで */
const PARALLEL = 4;

/** 同時に limit 個まで fn を流す口（空くまで待たせ、待たせた順に流す。空いた枠は待っているものにそのまま渡す） */
export function limiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active < limit) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export interface AllChangesDeps {
  /**
   * 作業場所の一覧（本体が先。Git の作業場所を持たないプロジェクトは空）。WorktreeService.list を渡す
   * （HEAD の見張りも一覧に合わせるので、全変更を開いている間はどのプロジェクトのブランチの切り替えも worktrees_changed で届く）
   */
  list(project: Project): Promise<GitWorktree[]>;
}

export class AllChangesCounter {
  /** 受け口の頼みが重なっても（初めの全部と、知らせを受けた 1 つの取り直し）、同時に流す数はこの 1 つの口で絞る */
  private readonly run = limiter(PARALLEL);

  constructor(private readonly deps: AllChangesDeps) {}

  /** 渡したプロジェクトを渡した順に数える（数えられなかったプロジェクトは error に理由を入れ、ほかは数える） */
  async count(projects: readonly Project[]): Promise<AllChanges> {
    return { projects: await Promise.all(projects.map((p) => this.countProject(p).catch((e: unknown): ProjectChanges => ({ project_id: p.id, repo: true, workplaces: [], error: errorMessage(e) })))) };
  }

  private async countProject(project: Project): Promise<ProjectChanges> {
    const repo = project.repo_path;
    const { list, hasRemote } = await this.run(async () => {
      const found = await this.deps.list(project);
      return { list: found, hasRemote: found.length > 0 && (await hasRemoteIn(repo)) };
    });
    if (list.length === 0) return { project_id: project.id, repo: false, workplaces: [], error: null };
    const workplaces = await Promise.all(
      list.map(async (w) => ({
        worktree: w.main ? null : w.path,
        branch: w.branch,
        missing: !isUsableWorktree(w),
        has_remote: hasRemote,
        ...(await this.run(() => leftoversOf(repo, w, hasRemote))),
      })),
    );
    return { project_id: project.id, repo: true, workplaces, error: null };
  }
}
