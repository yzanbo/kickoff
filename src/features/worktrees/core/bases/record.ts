// 新しいブランチを何から作ったかを覚える決まり。覚えられなくても作ったワークツリーは使わせる（元の行が出ないだけにする）
import fs from "node:fs/promises";
import { localRef } from "@shared/foundation/worktreeBase";
import type { ResolvedBase } from "@/foundation/core/workplace/bases";
import { inDefaultBranch } from "@/foundation/core/workplace/defaultBranch";
import { ancestry, gitCommonDir } from "@/foundation/core/workplace/reads";
import type { AddedWorktree } from "@/features/worktrees/core/create";
import type { WorktreeBaseRow, WorktreeBaseStore } from "@/features/worktrees/core/db/worktreeBases";

/** 記録のリポジトリの鍵（本体とワークツリーで共通の .git の、リンクを解いた場所。どの作業場所・どのプロジェクトから見ても同じ行になる） */
const repoKey = async (dir: string): Promise<string> => fs.realpath(await gitCommonDir(dir));

/** 作ったワークツリーのブランチと、その元（base は、新しく作らなかった・まだコミットがないなら null） */
interface MadeBranch {
  projectId: number;
  repo: string;
  branch: string;
  how: AddedWorktree["how"];
  base: ResolvedBase | null;
}

export class WorktreeBaseRecords {
  constructor(private readonly store: WorktreeBaseStore) {}

  /** ブランチの記録（なければ・読めなければ null） */
  async of(dir: string, branch: string): Promise<WorktreeBaseRow | null> {
    return this.quietly("読めませんでした", async () => this.store.get(await repoKey(dir), branch) ?? null);
  }

  /** リポジトリの全部の記録（ブランチの名前 → 記録。読めなければ空） */
  async all(dir: string): Promise<ReadonlyMap<string, WorktreeBaseRow>> {
    const rows = await this.quietly("読めませんでした", async () => this.store.list(await repoKey(dir)));
    return new Map(rows?.map((row) => [row.branch, row]));
  }

  /**
   * ワークツリーを作ったあとの記録。新しく作ったら書き換える（ブランチから外れたコミットから作ったなら、比べる元のブランチがないので消す）。
   * もうあるブランチを取り出したなら、記録のコミットを含まないときだけ消す（名前を使い回した別のブランチ。調べられなければ残す）
   */
  async made({ projectId, repo, branch, how, base }: MadeBranch): Promise<void> {
    await this.quietly("覚えられませんでした", async () => {
      const key = await repoKey(repo);
      if (how === "branched") {
        if (!base?.ref) return this.store.remove(key, branch);
        // 調べられなければ「含まれていた」にする（誤ってマージ済みと出さない側）
        const in_default = await inDefaultBranch(repo, base.sha).catch(() => true);
        return this.store.put({ repo: key, branch, project_id: projectId, base_ref: base.ref, base_sha: base.sha, in_default });
      }
      const row = this.store.get(key, branch);
      if (row && (await ancestry(repo, row.base_sha, localRef(branch))) === false) this.store.remove(key, branch);
    });
  }

  /** 履歴でブランチの名前を変えた */
  async renamed(dir: string, from: string, to: string): Promise<void> {
    await this.quietly("書き直せませんでした", async () => this.store.rename(await repoKey(dir), from, to));
  }

  /** 失敗しても投げず、ログにだけ残す */
  private async quietly<T>(what: string, run: () => Promise<T>): Promise<T | null> {
    try {
      return await run();
    } catch (e) {
      console.warn(`[worktree] ブランチの元の記録を${what}`, e);
      return null;
    }
  }
}
