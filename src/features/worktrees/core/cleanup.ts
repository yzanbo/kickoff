// ワークツリーの後片付け（すぐの段で消えたことにしたあと、裏で進める段）を持つ: 段を順に進めて SSE worktree_cleanup で知らせる・
// 消している途中と後片付けの途中のフォルダを覚えて重ねた頼みを 409 で断る
import { randomUUID } from "node:crypto";
import { errorMessage } from "@shared/foundation/errors";
import { WORKTREE_CLEANUP_STEP_LABELS, type WorktreeCleanupError, type WorktreeCleanupEvent, type WorktreeCleanupJob, type WorktreeCleanupStep } from "@shared/worktrees/cleanup";
import { Conflict } from "@/foundation/core/errors";

/** 後片付けの段 1 つ（progress で写した割合 0〜1 を知らせる。できなければ投げる = 理由の 1 行目を知らせる） */
export interface CleanupStepRun {
  step: WorktreeCleanupStep;
  run(progress: (ratio: number) => void): Promise<void>;
}

/** 始める後片付け */
export interface CleanupPlan {
  projectId: number;
  path: string;
  branch: string | null;
  windowId: string | null;
  /** 頼んだチャット（AI の後始末。できなかったらお知らせを残す。画面からなら null） */
  byChatId: number | null;
  /** 外付けから Mac 内のゴミ箱へ写すゴミ箱の件（写している間は戻す・完全に消すを断る。なければ null） */
  trashId: string | null;
  steps: CleanupStepRun[];
}

interface Job {
  info: WorktreeCleanupJob;
  byChatId: number | null;
  trashId: string | null;
  /** 試し終えた段（できなかった段も。できなかったことはもう知らせてある） */
  done: Set<WorktreeCleanupStep>;
}

export interface WorktreeCleanupDeps {
  publish(event: { type: "worktree_cleanup" } & WorktreeCleanupEvent): void;
  /** できなかった段を、頼んだチャットのお知らせに残す（AI の答えには後片付けの結果が入らないため） */
  notice(chatId: number, message: string): void;
}

export class WorktreeCleanups {
  private readonly jobs = new Map<string, Job & { promise: Promise<void> }>();
  /** すぐの段の途中のフォルダ */
  private readonly removing = new Set<string>();

  constructor(private readonly deps: WorktreeCleanupDeps) {}

  /** そのフォルダを消している途中・後片付けの途中か */
  busy(path: string): boolean {
    return this.removing.has(path) || [...this.jobs.values()].some((j) => j.info.path === path);
  }

  /** すぐの段を始める（重ねて消す頼みは 409）。済んだら返した関数で外す（後片付けを始めたなら、そちらが途中のフォルダとして覚え続ける） */
  claim(path: string): () => void {
    if (this.busy(path)) throw new Conflict("このワークツリーはいま消している途中です（後片付けが済んでから、もう一度試してください）");
    this.removing.add(path);
    return () => void this.removing.delete(path);
  }

  /** そのゴミ箱の件を外付けから写している途中か（写し終える前に戻す・消すと、写しかけが残る） */
  copying(trashId: string): boolean {
    return [...this.jobs.values()].some((j) => j.trashId === trashId && !j.done.has("trash_copy"));
  }

  count(): number {
    return this.jobs.size;
  }

  /** 後片付けを裏で始め、ID を返す（段がなければ始めずに null） */
  start(plan: CleanupPlan): string | null {
    if (plan.steps.length === 0) return null;
    const info: WorktreeCleanupJob = { id: randomUUID(), project_id: plan.projectId, path: plan.path, branch: plan.branch, window_id: plan.windowId, steps: plan.steps.map((s) => s.step) };
    const job = { info, byChatId: plan.byChatId, trashId: plan.trashId, done: new Set<WorktreeCleanupStep>() };
    this.publish({ ...info, state: "started" });
    const promise = this.run(job, plan.steps).finally(() => this.jobs.delete(info.id));
    this.jobs.set(info.id, { ...job, promise });
    return info.id;
  }

  private publish(event: WorktreeCleanupEvent): void {
    this.deps.publish({ type: "worktree_cleanup", ...event });
  }

  /** 段を順に試し（1 つできなくても残りは進める）、全部を試してから済んだ・失敗を知らせる */
  private async run(job: Job, steps: CleanupStepRun[]): Promise<void> {
    const errors: WorktreeCleanupError[] = [];
    for (const { step, run } of steps) {
      this.publish({ ...job.info, state: "progress", step, progress: null });
      // 1% 刻みに間引く（6 万ファイルを写すと 1 つごとでは知らせが多すぎる）
      let shown = -1;
      const progress = (ratio: number) => {
        const percent = Math.floor(Math.min(1, Math.max(0, ratio)) * 100);
        if (percent === shown) return;
        shown = percent;
        this.publish({ ...job.info, state: "progress", step, progress: percent / 100 });
      };
      try {
        await run(progress);
      } catch (e) {
        errors.push({ step, message: errorMessage(e).split("\n")[0] });
      }
      job.done.add(step);
    }
    if (errors.length === 0) return this.publish({ ...job.info, state: "done" });
    this.publish({ ...job.info, state: "failed", errors });
    if (job.byChatId !== null) {
      const lines = errors.map((e) => `・${WORKTREE_CLEANUP_STEP_LABELS[e.step]}: ${e.message}`);
      this.deps.notice(job.byChatId, [`ワークツリー${job.info.branch ? `（ブランチ ${job.info.branch}）` : ""}の後片付けの一部ができませんでした。`, ...lines].join("\n"));
    }
  }
}
