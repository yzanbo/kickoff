// ワークツリーの一覧に、元のブランチのいまの様子を付ける（マージ済みか・あと何件かは覚えず、そのつど手元の Git で調べる。通信はしない）
import type { GitWorktree } from "@shared/foundation/workplace";
import { baseRefName } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { MergedIntoState, WorktreeBaseStatus } from "@shared/worktrees/baseStatus";
import { limiter } from "@/foundation/core/system/limiter";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { git } from "@/foundation/core/workplace/git";
import { ancestry } from "@/foundation/core/workplace/reads";
import type { WorktreeBaseRow } from "@/features/worktrees/core/db/worktreeBases";
import type { MergedBase } from "@/features/worktrees/core/schema";
import type { WorktreeBaseRecords } from "./record";
import { baseNameOf, baseTipsOf, defaultBranchOf, isGoneFromRemotes, mergeTargetTips, readBranchTips, tipsNamed, type BranchTips, type LinkedRemote } from "./refs";
import { baseVerdictOf } from "./status";

/** 同時に流す git の数（ワークツリーの数だけ一度に起こさない） */
const PARALLEL = 4;
/** 覚えておく答えの数。鍵がコミットの番号で、同じ番号なら答えは変わらないので、期限は付けない */
const ANSWERS = { ms: Infinity, max: 500 };

export class WorktreeBaseStatuses {
  private readonly run = limiter(PARALLEL);
  private readonly contained = ttlCache<string, boolean>(ANSWERS);
  private readonly counts = ttlCache<string, number>(ANSWERS);

  constructor(private readonly deps: { records: Pick<WorktreeBaseRecords, "all">; linkedRemote: (project: Project) => Promise<LinkedRemote | null> }) {}

  /** 一覧に元の様子を付ける（本体・記録のないブランチには付けない）。調べる所で失敗しても、一覧はそのまま返す */
  async attach(project: Project, list: GitWorktree[]): Promise<GitWorktree[]> {
    // Git で管理していないプロジェクト（一覧が空）では、記録を読めないと警告が出るので聞かない
    if (!list.some((w) => !w.main && w.branch !== null)) return list;
    const repo = project.repo_path;
    const rows = await this.deps.records.all(repo);
    const rowOf = (w: GitWorktree) => (w.main || w.branch === null ? undefined : rows.get(w.branch));
    if (!list.some(rowOf)) return list;
    try {
      const branches = await readBranchTips(repo, () => this.deps.linkedRemote(project));
      // 同じ元のワークツリーがいくつあっても、先を聞くのは 1 回
      const known = new Map<string, Promise<string[]>>();
      const tipsOf = (ref: string): Promise<string[]> => {
        const tips = known.get(ref) ?? this.run(() => baseTipsOf(repo, branches, ref));
        known.set(ref, tips);
        return tips;
      };
      return await Promise.all(
        list.map(async (w) => {
          const row = rowOf(w);
          return row ? { ...w, base: await this.statusOf(repo, branches, w.head, row, await tipsOf(row.base_ref)) } : w;
        }),
      );
    } catch (e) {
      console.warn("[worktree] 元のブランチの様子を調べられませんでした", e);
      return list;
    }
  }

  private async statusOf(repo: string, branches: BranchTips, head: string, row: WorktreeBaseRow, tips: readonly string[]): Promise<WorktreeBaseStatus> {
    const isDefault = baseNameOf(branches, row.base_ref)?.isDefault ?? false;
    const defaultName = defaultBranchOf(branches);
    const pull = isDefault || row.merged === null ? null : await this.pullOf(repo, branches, tips, row.merged, defaultName);
    const verdict = baseVerdictOf({
      isDefault,
      exists: tips.length > 0,
      defaultName,
      inDefault: isDefault || row.in_default || defaultName === null ? null : await this.allIn(repo, tips, tipsNamed(branches, defaultName)),
      startedInDefault: row.in_default,
      pull: pull && { into: pull.into, into_state: pull.into_state },
    });
    // 比べる相手は、マージ先と確かめたもの（PR の行き先なら pullOf が見た先）
    const target = () => (pull?.into === verdict.into ? pull.tips : tipsNamed(branches, verdict.into!));
    const against = verdict.into === null ? tips : verdict.into_state === "ready" ? target() : [];
    return { name: baseRefName(row.base_ref), ...verdict, pending: await this.countMissing(repo, against, head) };
  }

  /**
   * 覚えた PR の行き先（元のブランチが残っていて、いまの先が PR に入っていなければ null = マージのあとに進んだ）。
   * tips は行き先のいまの先。送り先がさらに既定のブランチに入っていれば、既定のブランチを行き先にする（取り込む相手はそちら）。送り先が手元で古ければ、数えても 0 件に見えるので behind にする
   */
  private async pullOf(repo: string, branches: BranchTips, tips: readonly string[], merged: MergedBase, defaultName: string | null): Promise<{ into: string; into_state: MergedIntoState; tips: readonly string[] } | null> {
    const inside = await Promise.all(tips.map(async (tip) => merged.tips.includes(tip) || (await this.isIn(repo, tip, merged.head_sha)) === true));
    if (inside.includes(false)) return null;
    const landed = [merged.merge_commit ?? merged.head_sha];
    const inDefault = defaultName === null ? [] : tipsNamed(branches, defaultName);
    if (defaultName !== null && (await this.allIn(repo, landed, inDefault)) === true) return { into: defaultName, into_state: "ready", tips: inDefault };
    const into = mergeTargetTips(branches, merged.into);
    if (into.length === 0) return { into: merged.into, into_state: "missing", tips: into };
    return { into: merged.into, into_state: (await this.allIn(repo, landed, into)) === true ? "ready" : (await isGoneFromRemotes(repo, branches, merged.into)) ? "removed" : "behind", tips: into };
  }

  /** commits が全部、targets のどれかに含まれているか（含まれないものがなく、調べられないものがあれば null） */
  private async allIn(repo: string, commits: readonly string[], targets: readonly string[]): Promise<boolean | null> {
    const answers = await Promise.all(
      commits.map(async (commit) => {
        const found = await Promise.all(targets.map((target) => (commit === target ? true : this.isIn(repo, commit, target))));
        return found.includes(true) ? true : found.includes(null) ? null : false;
      }),
    );
    return answers.includes(false) ? false : answers.includes(null) ? null : true;
  }

  private isIn(repo: string, commit: string, of: string): Promise<boolean | null> {
    return this.contained
      .getOrLoad([repo, commit, of].join("\0"), () =>
        this.run(async () => {
          const answer = await ancestry(repo, commit, of);
          // 失敗は覚えない（あとでコミットを取ってくれば調べられる）
          if (answer === null) throw new Error("調べられませんでした");
          return answer;
        }),
      )
      .catch(() => null);
  }

  /** tips のどれかにあって、head にないコミットの数（数える相手がない・調べられなければ null） */
  private async countMissing(repo: string, tips: readonly string[], head: string): Promise<number | null> {
    if (tips.length === 0) return null;
    const key = [repo, ...[...tips].sort(), head].join("\0");
    return this.counts.getOrLoad(key, () => this.run(async () => Number(await git(repo).text(["rev-list", "--count", ...tips, "--not", head, "--"])))).catch(() => null);
  }
}
