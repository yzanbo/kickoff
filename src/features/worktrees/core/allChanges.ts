// 全変更: プロジェクトの作業場所（本体・ワークツリー）ごとに残っているもの（コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット）を数える。
// 数え方はワークツリーを消す前の確かめと同じ leftoversIn。全部のプロジェクトを初めにまとめて数えるので、同時に流す git をこの機能の中で絞る
import { isUsableWorktree, type GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { AllChanges, ProjectChanges } from "@shared/worktrees/types";
import { errorMessage } from "@shared/foundation/errors";
import { limiter } from "@/foundation/core/system/limiter";
import { hasRemoteIn, leftoversIn, lossOf } from "./loss";

/** 同時に流す仕事（作業場所 1 つの数え・プロジェクト 1 つの一覧）の数（一覧の仕事は HEAD の見張りのために、ワークツリーの数だけ git を並べて流す） */
const PARALLEL = 4;

export interface AllChangesDeps {
  /**
   * 作業場所の一覧（本体が先。Git の作業場所を持たないプロジェクトは空）。WorktreeService.places を渡す
   * （HEAD の見張りも一覧に合わせるので、全変更で数えたプロジェクトのブランチの切り替え・コミット・プッシュは worktrees_changed で届く。見張りはアーカイブ・削除まで残る）
   */
  list(project: Project): Promise<GitWorktree[]>;
}

export class AllChangesCounter {
  /** ルートへの頼みが重なっても（初めの全部と、知らせを受けた 1 つの取り直し）、同時に流す数はこの 1 つの関数で絞る */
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
      list.map(async (w) => {
        const { changes, unpushed, only_here } = leftoversIn(await this.run(() => lossOf(repo, w, { hasRemote })));
        return { worktree: w.main ? null : w.path, branch: w.branch, missing: !isUsableWorktree(w), has_remote: hasRemote, changes, unpushed, only_here };
      }),
    );
    return { project_id: project.id, repo: true, workplaces, error: null };
  }
}
