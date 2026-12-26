// ゴミ箱のものを本当に消す（3 日たったものの片付けと、利用者の「完全に消す」。TrashService の中で使う）
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { TrashKind, TrashPurgeResult } from "@shared/trash/types";
import type { StoredTrashItem, TrashStore } from "./db/trash";
import type { PurgeContext, PurgeOutcome, TrashKindHandler } from "./kinds";

export interface PurgerDeps {
  items: TrashStore;
  handlerOf(kind: TrashKind): TrashKindHandler | undefined;
  /** その件の中身を置いたフォルダ */
  placeOf(item: StoredTrashItem): string;
  /** いまの時刻（消せなかった行に、試した時刻として書く） */
  now(): string;
  /** 1 件を本当に消したあとに呼ぶ（チャットの記録を消した分の DB の空きを返す） */
  onPurged?: () => void;
}

export interface PurgeAllHooks {
  /** 1 件消えるたびに呼ぶ */
  onPurged?(id: string): void;
  /** 消す直前に聞く。true なら消さずに残す（結果にも失敗にも入れない） */
  refuse?(item: StoredTrashItem): boolean;
}

/** まとめて消した結果（outcomes は 1 件ずつの結果。failures は投げたもの = 行は残る。どちらにもないものは、試さずに次へ回した） */
export interface PurgeAllResult {
  outcomes: Map<string, PurgeOutcome>;
  failures: { item: StoredTrashItem; error: unknown }[];
}

export class TrashPurger {
  /** いま本当に消している途中のものと、その終わり */
  private readonly running = new Map<string, Promise<PurgeOutcome>>();
  /** まとめて消すときの、順番を待っているもの（まとめて消すのは重なるので、頼まれた回ごとに持つ） */
  private readonly queues = new Set<Set<string>>();
  private readonly stopping = new AbortController();

  constructor(private readonly deps: PurgerDeps) {}

  /**
   * 本当に消す（種類ごとの扱い → 置き場のフォルダ → 覚え書き）。同じものをいま消している途中なら、その終わりを待つ
   * （片付けと、利用者の「完全に消す」が重なったとき、種類ごとの扱いを 2 回流さず、消し終わる前に次へ進ませないため）
   */
  purge(item: StoredTrashItem, ctx: PurgeContext = this.context(false)): Promise<PurgeOutcome> {
    const running = this.running.get(item.id);
    if (running) return running;
    const started = this.run(item, ctx).finally(() => this.running.delete(item.id));
    this.running.set(item.id, started);
    return started;
  }

  /** 1 回の片付けに渡すもの（同じ片付けの間は同じものを渡し続ける。上限をまたいで数えるため） */
  private context(limited: boolean): PurgeContext {
    return { limited, signal: this.stopping.signal };
  }

  /**
   * 本当に消している途中か（途中で戻すと、戻したのに中身がないことになる）。前に落ちて途中のままのもの・順番を待っているものも
   * （待つ間に戻すと、消した数に入ってしまう。まとめて消す種類では、一緒に使っているもの（サブエージェントの会話）も欠ける）
   */
  isPurging(item: StoredTrashItem): boolean {
    return item.purge_started_at !== null || this.running.has(item.id) || [...this.queues].some((q) => q.has(item.id));
  }

  /** やめる（いまの 1 回分を終えたところで止まる。続きは次の起動の片付けで） */
  stop(): void {
    this.stopping.abort();
  }

  private async run(item: StoredTrashItem, ctx: PurgeContext): Promise<PurgeOutcome> {
    ctx.signal.throwIfAborted();
    const outcome = (await this.deps.handlerOf(item.kind)?.purge?.(item, ctx)) ?? { kind: "purged" };
    if (outcome.kind === "kept") {
      this.deps.items.setKept(item.id, outcome.reason, this.deps.now());
      return outcome;
    }
    // フォルダの中身は 1 つずつ消える。途中で止まったものを、欠けたまま戻させない
    if (item.is_dir || "companions" in item.details) this.deps.items.startPurge(item.id, this.deps.now());
    await fs.rm(path.join(this.deps.placeOf(item), item.id), { recursive: true, force: true });
    this.deps.items.remove(item.id);
    this.deps.onPurged?.();
    return outcome;
  }

  /**
   * まとめて本当に消す。1 つ消せなくても残りは消す。まとめ方を決める種類（purgeEach）は、その種類のものを 1 度に渡し、ほかは並びのまま消す。
   * 前のものを消した間になくなったもの（プロジェクト・親のチャットと一緒に消えた行など）は飛ばす。やめたあとは、残りを試さない（失敗にもしない）
   */
  async purgeAll(items: readonly StoredTrashItem[], ctx: PurgeContext, { onPurged, refuse }: PurgeAllHooks = {}): Promise<PurgeAllResult> {
    const waiting = new Set(items.map((i) => i.id));
    this.queues.add(waiting);
    try {
      return await this.purgeWaiting(items, waiting, ctx, { onPurged, refuse });
    } finally {
      this.queues.delete(waiting);
    }
  }

  private async purgeWaiting(items: readonly StoredTrashItem[], waiting: Set<string>, ctx: PurgeContext, { onPurged, refuse }: PurgeAllHooks): Promise<PurgeAllResult> {
    const outcomes = new Map<string, PurgeOutcome>();
    const failures = new Map<string, { item: StoredTrashItem; error: unknown }>();
    const purgeOne = async (item: StoredTrashItem): Promise<PurgeOutcome | null> => {
      if (ctx.signal.aborted || !this.deps.items.get(item.id) || refuse?.(item)) return null;
      try {
        const outcome = await this.purge(item, ctx);
        outcomes.set(item.id, outcome);
        failures.delete(item.id);
        if (outcome.kind === "purged") onPurged?.(item.id);
        return outcome;
      } catch (error) {
        failures.set(item.id, { item, error });
        return null;
      }
    };
    const grouped = new Map<TrashKind, StoredTrashItem[]>();
    for (const item of items) {
      if (this.deps.handlerOf(item.kind)?.purgeEach) {
        grouped.set(item.kind, [...(grouped.get(item.kind) ?? []), item]);
        continue;
      }
      await purgeOne(item);
      waiting.delete(item.id);
    }
    for (const [kind, group] of grouped) {
      await this.deps.handlerOf(kind)?.purgeEach?.(group, purgeOne, ctx);
      for (const { id } of group) waiting.delete(id);
    }
    return { outcomes, failures: [...failures.values()] };
  }

  /** 使用容量の画面から選んだものを、待たずにまとめて完全に消す。signal で止めたら、残りは試さない */
  purgeChosen(ids: readonly string[], { signal, ...hooks }: { signal: AbortSignal } & PurgeAllHooks): Promise<PurgeAllResult> {
    const items = ids.flatMap((id) => this.deps.items.get(id) ?? []);
    return this.purgeAll(items, { limited: false, signal: AbortSignal.any([signal, this.stopping.signal]) }, hooks);
  }

  /**
   * 3 日を待たずに、利用者が選んだものを完全に消す（ゴミ箱の行の「完全に消す」・「ゴミ箱を空にする」）。もうないもの（戻した・消えた）は飛ばす。
   * 1 つ消せなくても残りは消し、最後に最初の失敗を投げる。消した数には、選んだもののうち、親のチャットと一緒に消えた子の行も数える
   */
  async purgeNow(ids: string[]): Promise<TrashPurgeResult> {
    const items = [...new Set(ids)].flatMap((id) => this.deps.items.get(id) ?? []);
    const { outcomes, failures } = await this.purgeAll(items, this.context(false));
    if (failures[0]) throw failures[0].error;
    const released = [...outcomes.values()].filter((o) => o.kind === "released").length;
    const kept = items.flatMap((item) => {
      const outcome = outcomes.get(item.id);
      return outcome?.kind === "kept" ? [{ id: item.id, label: item.label, reason: outcome.reason }] : [];
    });
    return { purged: items.filter((item) => !this.deps.items.get(item.id)).length - released, released, kept };
  }

  /** 片付け: before より前に入れたものと、前に消し始めて途中で終わったものを本当に消す（1 つ消せなくても残りは消す） */
  async purgeExpired(before: string): Promise<void> {
    const { failures } = await this.purgeAll(this.deps.items.toPurge(before), this.context(true));
    for (const { item, error } of failures) console.warn(`[trash] ${item.label} を消せませんでした: ${errorMessage(error)}`);
  }
}
