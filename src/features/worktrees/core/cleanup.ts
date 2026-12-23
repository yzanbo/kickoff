// ワークツリーの後片付け（すぐ済ませる手順で消えたことにしたあと、裏で進める手順）を持つ: 手順を 1 つずつ進めて SSE worktree_cleanup で知らせる・
// 消している途中と後片付けの途中のもの（フォルダ・GitHub 側のブランチ）を覚えて重ねた頼みを 409 で断る・終わるときは上限まで待ち、打ち切ったら済ませられなかった手順を表に残す（次の起動で画面が知らせる）
import { randomUUID } from "node:crypto";
import { errorMessage } from "@shared/foundation/errors";
import { WORKTREE_CLEANUP_STEP_LABELS, cleanupSubjectOf, cleanupSubjectText, type CleanupSubject, type WorktreeCleanupError, type WorktreeCleanupEvent, type WorktreeCleanupJob, type WorktreeCleanupStep } from "@shared/worktrees/cleanup";
import type { RemoteBranchTarget } from "@shared/worktrees/remoteBranch";
import type { Clock } from "@/foundation/core/clock";
import { Conflict } from "@/foundation/core/errors";
import { LINGERING_SETTLE_MS } from "@/foundation/core/feature";
import type { WorktreeStores } from "./db/stores";

/** 割合 0〜1 を 1% 刻みに間引いて渡す（6 万ファイルを写すとファイルごとに呼ばれ、そのままでは知らせが多すぎる） */
export function byPercent(report: (ratio: number) => void): (ratio: number) => void {
  let shown = -1;
  return (ratio) => {
    const percent = Math.floor(Math.min(1, Math.max(0, ratio)) * 100);
    if (percent === shown) return;
    shown = percent;
    report(percent / 100);
  };
}

/** コロンで終わる 1 行目に続けて添える行の数（git の「次のファイルが…:」のあとのファイル名。多すぎるとダイアログが長くなる） */
const REASON_DETAIL_LINES = 3;

/**
 * できなかった理由の 1 行（ダイアログ・お知らせに出す）。ふつうは 1 行目だけだが、git の「Your local changes to the following files would be overwritten by merge:」の
 * ようにコロンで終わる行は、続く字下げした行（ファイル名）を REASON_DETAIL_LINES まで「、」でつないで添える（1 行目だけでは何が問題か分からないため）。
 * プッシュの断りは、1 行目が送り先（To <URL>）なので除く
 */
export function reasonLine(message: string): string {
  const [first = "", ...rest] = message.replace(/^To \S+\n\s*(?=\S)/, "").split("\n");
  if (!/[:：]\s*$/.test(first)) return first;
  const details: string[] = [];
  for (const line of rest) {
    if (!/^\s+\S/.test(line)) break;
    details.push(line.trim());
  }
  if (details.length === 0) return first;
  const shown = details.slice(0, REASON_DETAIL_LINES).join("、");
  return `${first.trimEnd()} ${shown}${details.length > REASON_DETAIL_LINES ? ` ほか ${details.length - REASON_DETAIL_LINES} 件` : ""}`;
}

/** 後片付けの手順 1 つ（progress で写した割合 0〜1 を知らせる。できなければ投げる = 理由の 1 行（reasonLine）を知らせる） */
export interface CleanupStepRun {
  step: WorktreeCleanupStep;
  run(progress: (ratio: number) => void): Promise<void>;
}

/** 重ねた頼み（同じフォルダか、同じ GitHub 側のブランチを片付けている途中）。作業中のチャットの断り（ほかの Conflict）と分けて伝えるための型 */
export class CleanupBusy extends Conflict {}

/** 重なりを見る鍵: フォルダ */
export const folderKey = (path: string): string => `path:${path}`;
/** 重なりを見る鍵: GitHub 側のブランチ（gitDir は gitCommonDir の値。同じリポジトリを使う別のプロジェクトとも重ならないように、プロジェクトでなくリポジトリで見る） */
export const remoteBranchKey = (gitDir: string, target: RemoteBranchTarget): string => `branch:${gitDir}:${target.remote}/${target.branch}`;

/** 始める後片付け */
export interface CleanupPlan {
  projectId: number;
  /** 消したワークツリー（GitHub 側のブランチだけを消すなら null） */
  path: string | null;
  branch: string | null;
  windowId: string | null;
  /** 頼んだチャット（AI の後始末。できなかったらお知らせを残す。画面からなら null） */
  byChatId: number | null;
  /** 外付けから Mac 内のゴミ箱へ写すゴミ箱の件（写している間は戻す・完全に消すを断る。なければ null） */
  trashId: string | null;
  /** 済むまで重ねた頼みを断るもの（folderKey・remoteBranchKey） */
  keys: readonly string[];
  steps: CleanupStepRun[];
}

/** すぐ済ませる手順の途中のもの（ended = 済んだ。失敗でも） */
interface Claim {
  keys: readonly string[];
  ended: Promise<void>;
}

interface Job {
  info: WorktreeCleanupJob;
  byChatId: number | null;
  trashId: string | null;
  keys: readonly string[];
  /** 試し終えた手順（できなかった手順も。できなかったことはもう知らせてある） */
  done: Set<WorktreeCleanupStep>;
}

export interface WorktreeCleanupDeps {
  publish(event: { type: "worktree_cleanup" } & WorktreeCleanupEvent): void;
  leftovers: WorktreeStores["cleanupLeftovers"];
  clock: Pick<Clock, "sleep">;
  /** できなかった手順を、頼んだチャットのお知らせに残す（AI の答えには後片付けの結果が入らないため） */
  notice(chatId: number, message: string): void;
  /** 後片付けが 1 つ済んだ（重なって待っている AI の片付けの予約を試し直すため） */
  finished(): void;
}

export class WorktreeCleanups {
  private readonly jobs = new Map<string, Job & { promise: Promise<WorktreeCleanupError[]> }>();
  private readonly claims = new Set<Claim>();
  /** 打ち切って表に残した後片付け（そのあと済んだ手順は表から外す） */
  private readonly recorded = new Set<string>();
  /** 終わるときの待ちを打ち切った（このあと始まる後片付けは、済む前にプロセスが終わる） */
  private cutOff = false;

  constructor(private readonly deps: WorktreeCleanupDeps) {}

  /** それを消している途中・後片付けの途中か（key は folderKey・remoteBranchKey） */
  busy(key: string): boolean {
    return [...this.claims, ...this.jobs.values()].some((c) => c.keys.includes(key));
  }

  /** すぐ済ませる手順を始める（重ねて消す頼みは 409 = CleanupBusy）。済んだら返した関数で外す（後片付けを始めたなら、そちらが途中のものとして覚え続ける） */
  claim(keys: readonly string[], subject: CleanupSubject): () => void {
    if (keys.some((key) => this.busy(key))) throw new CleanupBusy(`${cleanupSubjectText(subject)}は、いま片付けている途中です（済んでから、もう一度試してください）`);
    let end = () => {};
    const claim: Claim = { keys, ended: new Promise<void>((resolve) => (end = resolve)) };
    this.claims.add(claim);
    return () => {
      this.claims.delete(claim);
      end();
    };
  }

  /** そのゴミ箱の件を外付けから写している途中か（写し終える前に戻す・消すと、写しかけが残る） */
  copying(trashId: string): boolean {
    return [...this.jobs.values()].some((j) => j.trashId === trashId && !j.done.has("trash_copy"));
  }

  /** その後片付けが済むのを待ち、できなかった手順を返す（もう済んだ・ない ID は空。スマホで頼んだ片付けの結果を知らせるため） */
  async settled(id: string): Promise<WorktreeCleanupError[]> {
    return (await this.jobs.get(id)?.promise) ?? [];
  }

  /** 動いている後片付け */
  list(): WorktreeCleanupJob[] {
    return [...this.jobs.values()].map((j) => j.info);
  }

  /** 途中のものの数（すぐ済ませる手順と、裏の後片付け） */
  count(): number {
    return this.claims.size + this.jobs.size;
  }

  /** 後片付けを裏で始め、ID を返す（手順がなければ始めずに、すぐ済ませる手順で済んだこと removed を知らせて null） */
  start(plan: CleanupPlan): string | null {
    const info: WorktreeCleanupJob = { id: randomUUID(), project_id: plan.projectId, path: plan.path, branch: plan.branch, window_id: plan.windowId, steps: plan.steps.map((s) => s.step) };
    if (plan.steps.length === 0) {
      this.publish({ ...info, state: "removed" });
      return null;
    }
    const job = { info, byChatId: plan.byChatId, trashId: plan.trashId, keys: plan.keys, done: new Set<WorktreeCleanupStep>() };
    this.publish({ ...info, state: "started" });
    const promise = this.run(job, plan.steps).finally(() => {
      this.jobs.delete(info.id);
      this.deps.finished();
    });
    this.jobs.set(info.id, { ...job, promise });
    if (this.cutOff) this.leave(job);
    return info.id;
  }

  private publish(event: WorktreeCleanupEvent): void {
    this.deps.publish({ type: "worktree_cleanup", ...event });
  }

  /** 手順を 1 つずつ試し（1 つできなくても残りは進める）、全部を試してから済んだ・失敗を知らせる */
  private async run(job: Job, steps: CleanupStepRun[]): Promise<WorktreeCleanupError[]> {
    const errors: WorktreeCleanupError[] = [];
    for (const { step, run } of steps) {
      this.publish({ ...job.info, state: "progress", step, progress: null });
      const progress = byPercent((ratio) => this.publish({ ...job.info, state: "progress", step, progress: ratio }));
      try {
        await run(progress);
      } catch (e) {
        errors.push({ step, message: reasonLine(errorMessage(e)) });
      }
      job.done.add(step);
      if (this.recorded.has(job.info.id)) this.record(job);
    }
    if (errors.length === 0) {
      this.publish({ ...job.info, state: "done" });
      return errors;
    }
    this.publish({ ...job.info, state: "failed", errors });
    if (job.byChatId !== null) {
      const lines = errors.map((e) => `・${WORKTREE_CLEANUP_STEP_LABELS[e.step]}: ${e.message}`);
      this.deps.notice(job.byChatId, [`${cleanupSubjectText(cleanupSubjectOf(job.info))}の後片付けの一部ができませんでした。`, ...lines].join("\n"));
    }
    return errors;
  }

  /** 打ち切った後片付けとして表に残す（このあと済んだ手順は、済むたびに表から外す） */
  private leave(job: Job): void {
    this.recorded.add(job.info.id);
    this.record(job);
  }

  /** 済ませられなかった手順を表に残す（外付けから写す手順は次の起動で続きを写すので入れない。残りがなければ表から外す） */
  private record(job: Job): void {
    const steps = job.info.steps.filter((s) => !job.done.has(s) && s !== "trash_copy");
    if (steps.length === 0) this.deps.leftovers.remove(job.info.id);
    else this.deps.leftovers.put({ id: job.info.id, project_id: job.info.project_id, path: job.info.path, branch: job.info.branch, steps });
  }

  /**
   * 途中のもの（すぐ済ませる手順と、裏の後片付け）が終わるのを limitMs まで待つ（コアが終わる前）。待ち切れなければ、済ませられなかった手順を表に残して false。
   * すぐ済ませる手順の途中で終わると、フォルダは消えたのに、チャットがそこを指したまま残る
   * （打ち切ったあとも手順は止めずに進め、プロセスが終わるまでに済んだ手順は表から外す。すぐ済ませる手順の途中だったものが、そのあとで始めた後片付けも表に残す）
   */
  async settle(limitMs = LINGERING_SETTLE_MS): Promise<boolean> {
    if (this.count() === 0) return true;
    const stop = new AbortController();
    // 待つ間に、画面などから始まったもの・すぐ済ませる手順に続く後片付けも待つ
    const all = async () => {
      while (this.count() > 0) await Promise.allSettled([...[...this.claims].map((c) => c.ended), ...[...this.jobs.values()].map((j) => j.promise)]);
      return true;
    };
    const finished = await Promise.race([
      all(),
      this.deps.clock.sleep(limitMs, stop.signal).then(() => false, () => true),
    ]);
    stop.abort();
    if (finished) return true;
    this.cutOff = true;
    for (const job of this.jobs.values()) this.leave(job);
    return false;
  }
}
