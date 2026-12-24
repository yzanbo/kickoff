// 元のブランチのマージ済みの PR。見つけて渡すのは github で、ここは、それがこの元のマージかを手元の Git で確かめて覚える
// （GitHub に聞けるのは見張りの間の新しい PR だけなので、一度確かめたら、あとで一覧から外れても・ブランチが消えても使えるように残す）
import type { Project } from "@shared/projects/types";
import { ancestry } from "@/foundation/core/workplace/reads";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { WorktreeBaseRow, WorktreeBaseStore } from "@/features/worktrees/core/db/worktreeBases";
import type { MergedPull } from "@/features/worktrees/core/schema";
import type { WorktreeBaseRecords } from "./record";
import { baseNameOf, baseTipsOf, readBranchTips, type LinkedRemote } from "./refs";

/** PR を探す元のブランチ */
export interface WatchedBase {
  /** 元のブランチの完全な名前 */
  ref: string;
  /** PR の元になっているはずのブランチの名前 */
  branch: string;
  /** 元にリモートのブランチを選んだなら、そのリモート（手元のブランチなら null = 置くリモートから決める） */
  remote: string | null;
  /** これより後にマージされた PR だけを見る（同じ名前を使い回した、前の PR を除く） */
  since: string;
}

/** 元のブランチ（ref）の、マージ済みの PR */
export interface BasePull extends MergedPull {
  ref: string;
}

export interface WorktreeBasePullsDeps {
  store: Pick<WorktreeBaseStore, "setMerged">;
  records: Pick<WorktreeBaseRecords, "all">;
  /** プロジェクト（消したなら undefined） */
  projectOf(projectId: number): Project | undefined;
  /** PR の連携先のリモート（なければ null） */
  linkedRemote(project: Project): Promise<LinkedRemote | null>;
  /** 覚えたので、一覧を取り直させる */
  changed(projectId: number): void;
}

/** ワークツリーを作ったとき（もう PR を覚えていれば、それがマージされたとき） */
const sinceOf = (row: WorktreeBaseRow): string => row.merged?.merged_at ?? row.created_at;

/** a が b より後か（GitHub の日時は秒までで、書き方が DB と違うので、文字では比べない） */
const isLater = (a: string, b: string): boolean => Date.parse(a) > Date.parse(b);

export class WorktreeBasePulls {
  constructor(private readonly deps: WorktreeBasePullsDeps) {}

  /** PR を探す元のブランチ（いまワークツリーがあるものだけ。既定のブランチは、マージされる側なので見ない） */
  async watched(projectId: number): Promise<WatchedBase[]> {
    const project = this.deps.projectOf(projectId);
    const rows = project ? await this.rowsIn(project.repo_path) : [];
    if (!project || rows.length === 0) return [];
    const branches = await readBranchTips(project.repo_path, () => this.deps.linkedRemote(project));
    const found = new Map<string, WatchedBase>();
    for (const row of rows) {
      const name = baseNameOf(branches, row.base_ref);
      if (name === null || name.isDefault) continue;
      const known = found.get(row.base_ref);
      if (known && !isLater(known.since, sinceOf(row))) continue;
      found.set(row.base_ref, { ref: row.base_ref, branch: name.branch, remote: name.remote, since: sinceOf(row) });
    }
    return [...found.values()];
  }

  /** 見つけたマージ済みの PR から、それぞれのワークツリーの元のマージだと確かめられた、いちばん新しいものを覚える（調べられなければ覚えない。次の見張りでまた渡される） */
  async merged(projectId: number, pulls: readonly BasePull[]): Promise<void> {
    if (pulls.length === 0) return;
    const project = this.deps.projectOf(projectId);
    const rows = project ? await this.rowsIn(project.repo_path) : [];
    if (!project || rows.length === 0) return;
    const repo = project.repo_path;
    const branches = await readBranchTips(repo, () => this.deps.linkedRemote(project));
    let changed = false;
    for (const row of rows) {
      const newer = pulls.filter((p) => p.ref === row.base_ref && isLater(p.merged_at, sinceOf(row))).sort((a, b) => (isLater(a.merged_at, b.merged_at) ? -1 : 1));
      if (newer.length === 0) continue;
      const tips = await baseTipsOf(repo, branches, row.base_ref);
      for (const pull of newer) {
        const inside = await mergedTips(repo, row, tips, pull);
        if (inside === null) continue;
        const { number, into, head_sha, merge_commit, merged_at } = pull;
        changed = this.deps.store.setMerged(row, { number, into, head_sha, merge_commit, merged_at, tips: inside }) || changed;
        break;
      }
    }
    if (changed) this.deps.changed(projectId);
  }

  /** いまワークツリーがあるブランチの記録 */
  private async rowsIn(repo: string): Promise<WorktreeBaseRow[]> {
    const all = await this.deps.records.all(repo);
    if (all.size === 0) return [];
    return (await listWorktrees(repo)).flatMap((w) => (w.main || w.branch === null ? [] : (all.get(w.branch) ?? [])));
  }
}

/**
 * その PR が、この元のマージなら、PR に入っている元の先（違う・調べられなければ null）。見分けは次のどちらか:
 * いまの先が全部 PR に入っている（作ったあとにリベースしていてもよい）か、作ったときの元のコミットが PR に入っている（元のブランチがもう消えていてもよい）
 */
async function mergedTips(repo: string, row: WorktreeBaseRow, tips: readonly string[], pull: BasePull): Promise<string[] | null> {
  const answers = await Promise.all(tips.map((tip) => ancestry(repo, tip, pull.head_sha)));
  const inside = tips.filter((_, i) => answers[i] === true);
  if (tips.length > 0 && inside.length === tips.length) return inside;
  return (await ancestry(repo, row.base_sha, pull.head_sha)) === true ? inside : null;
}
