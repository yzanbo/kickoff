// まとめて消す。1 度に 1 つのまとまりだけを、1 件ずつ持ち主の機能に頼む。どこまで進んだかを表に書き、途中で終わったら次の起動で知らせる
import { errorMessage } from "@shared/foundation/errors";
import { storageKindOf, type StorageKind, type StorageRemovalProgress, type StorageRemoveBody } from "@shared/storage/types";
import type { TimerHandle } from "@/foundation/core/clock";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { Kernel } from "@/foundation/core/kernel";
import { settleWork } from "@/foundation/core/lingering";
import { finishedNotice, interruptedNotice, type Finished } from "./removalText";
import type { StorageRemoveOutcome, StorageSource, StorageSources } from "./sources";
import type { JobState, StorageJob, StorageStore } from "./store";

/** 進みの知らせは多くてもこの間ごと（小さなものを何百件も消すときに、画面が読み直し続けないように） */
const PROGRESS_EVERY_MS = 300;

type Target = StorageJob["targets"][number];

export interface RemoverDeps {
  sources: StorageSources;
  store: StorageStore;
  /** 消したあとに測り直す */
  remeasure(kinds: ReadonlySet<StorageKind>): void;
}

export class StorageRemover {
  private job: StorageJob | null = null;
  private running: Promise<void> | null = null;
  private stopping = false;
  private progressTimer: TimerHandle | null = null;

  constructor(
    private readonly k: Pick<Kernel, "bus" | "clock" | "log">,
    private readonly deps: RemoverDeps,
  ) {}

  progress(): StorageRemovalProgress | null {
    const { job } = this;
    return job && { kind: job.kind, total: job.targets.length, finished: job.targets.filter((t) => t.state === "done").length };
  }

  /** 終わるときは、いま消している 1 件だけを待つ（残りは次の起動で知らせる） */
  readonly lingering = {
    count: () => (this.running ? 1 : 0),
    settle: async () => {
      this.stopping = true;
      await settleWork(this.k.clock, { count: () => (this.running ? 1 : 0), pending: () => (this.running ? [this.running] : []) });
    },
  };

  stop(): void {
    this.stopping = true;
    this.k.clock.clearTimeout(this.progressTimer);
  }

  remove({ how, targets, options }: StorageRemoveBody): void {
    if (this.job) throw new Conflict("ほかのものを消しています。終わってからもう一度試してください");
    const kinds = new Set(targets.map((t) => this.sourceOf(t.source).kind));
    const [kind] = kinds;
    if (kind === undefined || kinds.size > 1) throw new Invalid("消すものは、1 つの種類の中から選んでください");
    const { removal } = storageKindOf(kind);
    if (removal === "none" || (how === "trash" && removal !== "both")) throw new Invalid("この種類は、ここからは消せません");
    // 初めの待ちより前に覚える（続けて届いた 2 つ目を断るため）
    this.job = { kind, how, options, targets: targets.map((t) => ({ ...t, state: "waiting" })), cleanups: [] };
    this.deps.store.saveNotice(null);
    this.running = this.run(this.job)
      .catch((e: unknown) => this.k.log.error("使用容量の画面からまとめて消す処理が止まりました", e))
      .finally(() => {
        this.running = null;
        this.job = null;
        this.publish();
      });
    this.publish();
  }

  /** 前の起動で途中になった分を知らせ、残っていた片付けを流す */
  recover(): void {
    const { store } = this.deps;
    const job = store.job();
    if (!job) return;
    const notice = interruptedNotice(job);
    if (notice) store.saveNotice(notice);
    // 片付けの途中でまた終わっても、次の起動で流せるように、済むまで覚えておく
    store.saveJob(job.cleanups.length > 0 ? { ...job, targets: [] } : null);
    if (job.cleanups.length === 0) return;
    const releases = job.cleanups.flatMap((id) => this.deps.sources.get(id)?.holdCleanup?.() ?? []);
    void this.cleanUp(releases).then(() => {
      // 待つ間に新しく消し始めていたら、その覚えを消さない（同じ片付けをそちらが流す）
      if (!this.job && !this.stopping) store.saveJob(null);
    });
  }

  private publish(): void {
    if (!this.stopping) this.k.bus.publish({ type: "storage" });
  }

  private publishSoon(): void {
    this.progressTimer ??= this.k.clock.setTimeout(() => {
      this.progressTimer = null;
      this.publish();
    }, PROGRESS_EVERY_MS);
  }

  private sourceOf(id: string): StorageSource & Required<Pick<StorageSource, "remove">> {
    const source = this.deps.sources.get(id);
    if (!source?.remove) throw new Invalid("この種類は、ここからは消せません");
    return source as StorageSource & Required<Pick<StorageSource, "remove">>;
  }

  private async run(job: StorageJob): Promise<void> {
    const { store } = this.deps;
    const sources = [...new Set(job.targets.map((t) => t.source))].map((id) => this.sourceOf(id));
    job.targets = await this.ordered(job.targets, sources);
    job.cleanups = sources.filter((s) => s.holdCleanup).map((s) => s.id);
    store.saveJob(job);
    const releases = sources.flatMap((s) => s.holdCleanup?.() ?? []);
    const finished: Finished[] = [];
    for (const target of job.targets) {
      if (this.stopping) return;
      finished.push({ label: target.label, outcome: await this.one(job, target) });
      this.publishSoon();
    }
    // 終わるときは片付けを始めない（覚えが残るので、次の起動で流す）
    if (this.stopping) return;
    await this.cleanUp(releases);
    if (this.stopping) return;
    store.saveJob(null);
    const notice = finishedNotice(job.how, finished);
    const clean = notice.details.length === 0;
    if (!clean) store.saveNotice(notice);
    this.k.bus.publish({ type: "storage_removed", text: notice.text, clean });
    this.deps.remeasure(new Set([job.kind, ...(job.how === "purge" ? sources.flatMap((s) => s.affects ?? []) : []), ...(storageKindOf(job.kind).removal === "both" ? (["trash"] as const) : [])]));
  }

  private async one(job: StorageJob, target: Target): Promise<StorageRemoveOutcome> {
    const mark = (state: JobState) => {
      target.state = state;
      this.deps.store.saveJob(job);
    };
    let outcome: StorageRemoveOutcome;
    try {
      outcome = await this.sourceOf(target.source).remove(target.id, job.how, {
        seen: target.mark,
        options: job.options,
        onTrashed: () => mark("trashed"),
        onPurging: () => mark("purging"),
      });
    } catch (e) {
      outcome = { kind: "kept", reason: errorMessage(e) };
    }
    // 終わるときに止められて残ったものは、次の起動で残りとして知らせる
    const settled = outcome.kind === "purged" || outcome.kind === "gone" || (outcome.kind === "trashed" && job.how === "trash");
    if (settled || !this.stopping) mark("done");
    return outcome;
  }

  private async ordered(targets: readonly Target[], sources: readonly StorageSource[]): Promise<Target[]> {
    const lists = await Promise.all(
      sources.map(async (source) => {
        const mine = targets.filter((t) => t.source === source.id);
        const ids = (await source.order?.(mine.map((t) => t.id))) ?? [];
        const sorted = ids.flatMap((id) => mine.find((t) => t.id === id) ?? []);
        return [...sorted, ...mine.filter((t) => !sorted.includes(t))];
      }),
    );
    return lists.flat();
  }

  private async cleanUp(releases: readonly (() => Promise<void>)[]): Promise<void> {
    for (const release of releases) await release().catch((e: unknown) => this.k.log.warn("まとめて消したあとの片付けが済みませんでした", e));
  }
}
