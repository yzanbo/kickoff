// 使用容量を測る順番。1 度に 1 つだけ測り（ディスクとコアを取り合わない）、済んだものから保存して知らせる。
// 画面を閉じても、始めた測りは最後まで進める（次に開いたときの前の結果になる）
import { errorMessage } from "@shared/foundation/errors";
import type { AsideReader } from "@/foundation/core/db/readAside";
import type { Kernel } from "@/foundation/core/kernel";
import { diskNameFrom, type DiskMeter } from "@/foundation/core/system/diskUsage";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { missingVolumeOf } from "@/foundation/core/workplace/folderState";
import type { Measuring, StorageSource, StorageSources } from "./sources";
import type { StorageStore } from "./store";

export interface MeasurerDeps {
  sources: StorageSources;
  results: StorageStore["results"];
  meter: DiskMeter;
  read: AsideReader;
}

export class StorageMeasurer {
  private readonly waiting = new Set<string>();
  /** いまの続きの測りで、頼まれたもの（測り終えたものも） */
  private readonly asked = new Set<string>();
  private current: string | null = null;
  private running: Promise<void> | null = null;
  private shared = new Map<string, Promise<unknown>>();
  private readonly stopping = new AbortController();

  constructor(
    private readonly k: Pick<Kernel, "bus" | "clock" | "log" | "paths">,
    private readonly deps: MeasurerDeps,
  ) {}

  measuring = (id: string): boolean => this.current === id || this.waiting.has(id);

  /** 全部を測る。測っている間は相乗りし（別のウィンドウが開いても、初めからやり直さない）、頼まれていないものだけを足す */
  open(): void {
    this.request(this.deps.sources.all().filter((s) => !this.asked.has(s.id)));
  }

  /** 測り直す（いま測っているものも、頼んだあとの様子でもう一度） */
  request(sources: readonly StorageSource[]): void {
    if (this.stopping.signal.aborted || sources.length === 0) return;
    for (const { id } of sources) {
      this.waiting.add(id);
      this.asked.add(id);
    }
    this.shared = new Map();
    this.running ??= this.drain().finally(() => {
      this.running = null;
      this.asked.clear();
      // 終わり際に届いた頼みを取りこぼさない
      if (this.waiting.size > 0) this.request(this.deps.sources.all().filter((s) => this.waiting.has(s.id)));
      else this.publish();
    });
    this.publish();
  }

  /** 打ち切って、読んでいる接続と補助コマンドが終わるのを待つ（DB を閉じる前に呼ぶ） */
  async stop(): Promise<void> {
    this.stopping.abort();
    this.waiting.clear();
    await this.deps.meter.stop();
    await this.running;
  }

  private publish(): void {
    if (!this.stopping.signal.aborted) this.k.bus.publish({ type: "storage" });
  }

  private next(): StorageSource | undefined {
    const waiting = this.deps.sources.all().filter((s) => this.waiting.has(s.id));
    return waiting.toSorted((a, b) => a.cost - b.cost)[0];
  }

  private async drain(): Promise<void> {
    for (let source = this.next(); source; source = this.next()) {
      this.waiting.delete(source.id);
      this.current = source.id;
      try {
        await this.one(source);
      } catch (e) {
        // ディスクがいっぱいで結果も失敗も書けないとき。受け手のない失敗にするとコアが終わるので、前の数字のまま次へ進む
        this.k.log.warn(`使用容量（${source.id}）の結果を保存できませんでした: ${errorMessage(e)}`);
      } finally {
        this.current = null;
      }
      this.publish();
    }
  }

  private async one(source: StorageSource): Promise<void> {
    const { results } = this.deps;
    try {
      const result = await source.measure(this.tools(source.id));
      if (!this.stopping.signal.aborted) results.save(source.id, this.k.clock.iso(), result);
    } catch (e) {
      if (this.stopping.signal.aborted) return;
      this.k.log.warn(`使用容量（${source.id}）を測れませんでした: ${errorMessage(e)}`);
      results.fail(source.id);
    }
  }

  private tools(sourceId: string): Measuring {
    const { meter, read, results } = this.deps;
    const { signal } = this.stopping;
    const shared = this.shared;
    const once = <T>(key: string, make: () => Promise<T>): Promise<T> => {
      if (!shared.has(key)) shared.set(key, make());
      return shared.get(key) as Promise<T>;
    };
    const before = () => results.get(sourceId)?.result?.items ?? {};
    return {
      once,
      before,
      read: (sql) => read(sql, signal),
      folder: async (root, id) => {
        signal.throwIfAborted();
        const missing = await missingVolumeOf(root);
        if (missing !== null) {
          const last = id === undefined ? undefined : before()[id];
          return { bytes: last?.bytes ?? 0, freeable: last ? last.freeable : 0, errors: 0, disk: last?.disk ?? missing };
        }
        const real = realPathLoose(root);
        const held = await once("storage.roots", () => this.roots());
        const usage = await meter.measure(real, held.filter((p) => p !== real && isInside(real, p)));
        return { ...usage, disk: diskNameFrom(this.k.paths.dataDir, real) };
      },
    };
  }

  /** 全部の登録が数える場所（実体のパス）。1 つが答えられなければ、2 回数えたまま出さないよう測りごと失敗にする */
  private async roots(): Promise<string[]> {
    const lists = await Promise.all(this.deps.sources.all().map(async (s) => (await s.roots?.()) ?? []));
    return [...new Set(lists.flat().map(realPathLoose))];
  }
}
