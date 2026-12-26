// まとめて消す。1 度に 1 つのまとまりだけを、1 件ずつ持ち主の機能に頼む。どこまで進んだかを表に書き、途中で終わったら次の起動で知らせる
import { errorMessage } from "@shared/foundation/errors";
import { storageKindOf, type StorageKind, type StorageRemovalProgress, type StorageRemoveBody } from "@shared/storage/types";
import type { TimerHandle } from "@/foundation/core/clock";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { Kernel } from "@/foundation/core/kernel";
import { settleWork } from "@/foundation/core/lingering";
import { failedOutcome, finishedNotice, finishedOf, interruptedNotice, type LeftCounts } from "./removalText";
import { TRASH_SOURCE_ID, type StorageRemoveOutcome, type StorageSource, type StorageSources } from "./sources";
import type { JobTarget, StorageJob, StorageStore } from "./store";

/** 進みを覚えて知らせるのは、多くてもこの間ごと（覚えは全件を書くので、小さなものを何千件も消すときに 1 件ずつ書くと、コアが何秒も止まる） */
const PROGRESS_EVERY_MS = 300;

export interface RemoverDeps {
  sources: StorageSources;
  store: StorageStore;
  /** 消したあとに測り直す */
  remeasure(kinds: ReadonlySet<StorageKind>): void;
}

export class StorageRemover {
  private job: StorageJob | null = null;
  private running: Promise<void> | null = null;
  private surveying: Promise<void> = Promise.resolve();
  private recovering: Promise<void> = Promise.resolve();
  private readonly stopping = new AbortController();
  private progressTimer: TimerHandle | null = null;

  constructor(
    private readonly k: Pick<Kernel, "bus" | "clock" | "log">,
    private readonly deps: RemoverDeps,
  ) {}

  progress(): StorageRemovalProgress | null {
    const { job } = this;
    return job && { kind: job.kind, total: job.targets.length, finished: job.targets.filter((t) => t.state === "done").length };
  }

  /** まだ済んでいない仕事の数（消し終えたあとの片付けも 1 つと数える）。利用者が終えるときは、これがなくなるまで待つ */
  readonly unfinished = (): number => (this.running ? 1 + (this.job?.targets.filter((t) => t.state !== "done").length ?? 0) : 0);

  /** 待てない終わり方では、いま消している 1 件だけを待つ（残りは次の起動で知らせる） */
  readonly lingering = {
    count: () => (this.running ? 1 : 0),
    settle: async () => {
      this.stopping.abort();
      await settleWork(this.k.clock, { count: () => (this.running ? 1 : 0), pending: () => (this.running ? [this.running] : []) });
    },
  };

  stop(): void {
    this.stopping.abort();
    this.k.clock.clearTimeout(this.progressTimer);
  }

  remove({ how, targets, options }: StorageRemoveBody): void {
    if (this.job) throw new Conflict("ほかのものを消しています。終わってからもう一度試してください");
    const kinds = new Set(targets.map((t) => this.sourceOf(t.source).kind));
    const [kind] = kinds;
    if (kind === undefined || kinds.size > 1) throw new Invalid("消すものは、1 つの種類の中から選んでください");
    const { removal } = storageKindOf(kind);
    if (removal === "none" || (how === "trash" && removal !== "both")) throw new Invalid("この種類は、ここからは消せません");
    this.deps.store.saveNotice(null);
    // 初めの待ちより前に覚える（続けて届いた 2 つ目を断るため）
    const job: StorageJob = { kind, how, options, targets: targets.map((t) => ({ ...t, state: "waiting", trash_id: null, outcome: null })), cleanups: [] };
    this.job = job;
    this.running = this.run(job)
      .catch((e: unknown) => {
        this.k.log.error("使用容量の画面からまとめて消す処理が止まりました", e);
        this.finish(job, errorMessage(e));
      })
      .finally(() => {
        this.running = null;
        this.job = null;
        this.publish();
      });
    this.publish();
  }

  /** 前の起動で途中になった分を実物と比べて知らせ、残っていた片付けを流す */
  recover(): void {
    const { store } = this.deps;
    const job = store.job();
    if (!job) return;
    const releases = job.cleanups.flatMap((id) => this.deps.sources.get(id)?.holdCleanup?.() ?? []);
    const survey = this.survey(job).then(
      () => true,
      (e: unknown) => {
        this.k.log.warn("前の起動で消し切れなかったものを調べられませんでした", e);
        return false;
      },
    );
    this.surveying = survey.then(() => {});
    this.recovering = survey.then(async (surveyed) => {
      if (this.stopping.signal.aborted) return;
      await this.cleanUp(releases);
      if (surveyed && !this.stopping.signal.aborted) store.saveJob(null);
    });
  }

  /** 前の起動の残りを調べ終える（知らせが決まる）まで待つ */
  surveyed = (): Promise<void> => this.surveying;

  private async survey(job: StorageJob): Promise<void> {
    const { store } = this.deps;
    const left = await this.leftIn(job);
    if (this.stopping.signal.aborted) return;
    const notice = interruptedNotice(job, left);
    if (notice) store.saveNotice({ ...notice, unannounced: true });
    // 片付けの途中でまた終わっても、次の起動で流せるように、済むまで覚えておく
    store.saveJob(job.cleanups.length > 0 ? { ...job, targets: [] } : null);
    this.publish();
  }

  /** 済んでいなかったものの、いまの実物（覚えを書いてから終わるまでに進んだ分があるので、覚えだけでは決めない） */
  private async leftIn({ targets }: StorageJob): Promise<LeftCounts> {
    const counts: LeftCounts = { trashed: 0, resuming: 0, whole: 0, partial: 0 };
    const listed = new Map<string, Promise<ReadonlySet<string> | null>>();
    const listOf = (source: StorageSource) => {
      const sizes = this.deps.store.results.get(source.id)?.result?.items ?? {};
      const ids = async () => new Set((await source.list?.(sizes))?.items.map((i) => i.id));
      if (!listed.has(source.id)) listed.set(source.id, ids().catch(() => null));
      return listed.get(source.id)!;
    };
    for (const target of targets.filter((t) => t.state !== "done")) {
      if (target.trash_id !== null) {
        const left = this.deps.sources.get(TRASH_SOURCE_ID)?.leftOf?.(target.trash_id) ?? "whole";
        if (left !== "gone") counts[left === "partial" ? "resuming" : "trashed"]++;
        continue;
      }
      const source = this.deps.sources.get(target.source);
      if (!source) continue;
      if (source.leftOf) {
        const left = source.leftOf(target.id);
        // 自分で続きを消すのは、ゴミ箱の行だけ
        if (left !== "gone") counts[left === "whole" ? "whole" : source.id === TRASH_SOURCE_ID ? "resuming" : "partial"]++;
        continue;
      }
      const ids = await listOf(source);
      if (ids === null || ids.has(target.id)) counts[target.state === "purging" ? "partial" : "whole"]++;
    }
    return counts;
  }

  private publish(): void {
    if (!this.stopping.signal.aborted) this.k.bus.publish({ type: "storage" });
  }

  private saveSoon(): void {
    this.progressTimer ??= this.k.clock.setTimeout(() => {
      this.progressTimer = null;
      if (!this.job) return;
      this.deps.store.saveJob(this.job);
      this.publish();
    }, PROGRESS_EVERY_MS);
  }

  private sourceOf(id: string): StorageSource {
    const source = this.deps.sources.get(id);
    if (!source || (!source.remove && !source.removeMany)) throw new Invalid("この種類は、ここからは消せません");
    return source;
  }

  private async run(job: StorageJob): Promise<void> {
    const { store } = this.deps;
    // 前の起動の残りの覚えと知らせは、同じ所に書く。混ざらないよう、片付け終えてから始める
    await this.recovering;
    const sources = [...new Set(job.targets.map((t) => t.source))].map((id) => this.sourceOf(id));
    job.targets = await this.ordered(job.targets, sources);
    // 終わるときに止められて、前の起動の片付けが済んでいなければ、それも次の起動へ渡す
    job.cleanups = [...new Set([...(store.job()?.cleanups ?? []), ...sources.filter((s) => s.holdCleanup).map((s) => s.id)])];
    store.saveJob(job);
    const releases = sources.flatMap((s) => s.holdCleanup?.() ?? []);
    try {
      for (const source of sources) await this.removeOf(job, source);
    } finally {
      // 終わるときは片付けを始めない（覚えが残るので、次の起動で流す）
      if (!this.stopping.signal.aborted) await this.cleanUp(releases);
    }
    this.finish(job, null);
  }

  private async removeOf(job: StorageJob, source: StorageSource): Promise<void> {
    const { signal } = this.stopping;
    const mine = job.targets.filter((t) => t.source === source.id);
    if (!source.removeMany) {
      for (const target of mine) {
        if (signal.aborted) return;
        this.settled(job, target, await this.one(job, source, target));
      }
      return;
    }
    const byId = new Map(mine.map((t) => [t.id, t]));
    const onDone = (id: string, outcome: StorageRemoveOutcome) => {
      const target = byId.get(id);
      if (target && target.state !== "done") this.settled(job, target, outcome);
    };
    const outcomes = await source.removeMany([...byId.keys()], { signal, seen: (id) => byId.get(id)?.mark ?? null, onDone });
    for (const [id, outcome] of outcomes) onDone(id, outcome);
  }

  private async one(job: StorageJob, source: StorageSource, target: JobTarget): Promise<StorageRemoveOutcome> {
    const mark = (change: Partial<JobTarget>) => {
      Object.assign(target, change);
      this.deps.store.saveJob(job);
    };
    const { remove } = source;
    if (!remove) return { kind: "kept", reason: "この種類は、ここからは消せません" };
    try {
      return await remove(target.id, job.how, {
        seen: target.mark,
        options: job.options,
        onTrashed: (trashId) => mark({ state: "trashed", trash_id: trashId }),
        onPurging: () => mark({ state: "purging" }),
      });
    } catch (e) {
      return failedOutcome(target, errorMessage(e));
    }
  }

  private settled(job: StorageJob, target: JobTarget, outcome: StorageRemoveOutcome): void {
    // 終わるときに止められて残ったものは、次の起動で残りとして知らせる
    const complete = outcome.kind === "purged" || outcome.kind === "gone" || (outcome.kind === "trashed" && job.how === "trash");
    if (!complete && this.stopping.signal.aborted) return;
    Object.assign(target, { state: "done", outcome });
    this.saveSoon();
  }

  /** 結果を知らせて測り直す（failure = 途中で止まったわけ） */
  private finish(job: StorageJob, failure: string | null): void {
    const { store, sources, remeasure } = this.deps;
    if (this.stopping.signal.aborted) return store.saveJob(job);
    // 始めたあとに分かった、前の起動の残り（始めるときに、前の知らせは消している）
    const earlier = store.notice();
    store.saveJob(null);
    const notice = finishedNotice(job.how, finishedOf(job, failure));
    const clean = notice.details.length === 0;
    // 見えているウィンドウで知らせるまで覚えておく（⌘Q で隠したまま終わると、だれも見ていない）
    if (!clean) store.saveNotice({ text: [...(earlier ? [earlier.text] : []), notice.text].join("。"), details: [...(earlier?.details ?? []), ...notice.details], unannounced: true });
    this.k.bus.publish({ type: "storage_removed", text: notice.text, clean });
    const affected = job.how === "purge" ? job.targets.flatMap((t) => sources.get(t.source)?.affects ?? []) : [];
    remeasure(new Set([job.kind, ...affected, ...(storageKindOf(job.kind).removal === "both" ? (["trash"] as const) : [])]));
  }

  private async ordered(targets: readonly JobTarget[], sources: readonly StorageSource[]): Promise<JobTarget[]> {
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
