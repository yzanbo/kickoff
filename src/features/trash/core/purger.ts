// ゴミ箱のものを本当に消す（片付けと、利用者の「完全に消す」が通る 1 つの道）
import fs from "node:fs/promises";
import path from "node:path";
import type { TrashKind } from "@shared/trash/types";
import type { StoredTrashItem, TrashStore } from "@/features/trash/core/db/trash";
import type { TrashKindHandler } from "./kinds";

interface TrashPurgerDeps {
  items: TrashStore;
  handlerOf(kind: TrashKind): TrashKindHandler | undefined;
  /** その件の中身を置いたフォルダ */
  placeOf(item: StoredTrashItem): string;
}

export class TrashPurger {
  /** いま本当に消している途中のもの（済んだら終わる約束） */
  private readonly purging = new Map<string, Promise<void>>();
  private readonly stopping = new AbortController();

  constructor(private readonly deps: TrashPurgerDeps) {}

  /** 消している途中か（中身が半分なくなっているかもしれないので、戻さない）。前に落ちて途中のままのものも */
  isPurging(item: StoredTrashItem): boolean {
    return item.purge_started_at !== null || this.purging.has(item.id);
  }

  get stopped(): boolean {
    return this.stopping.signal.aborted;
  }

  /** やめる（いまの 1 回分を終えたところで止まる。続きは次の起動の片付けで） */
  stop(): void {
    this.stopping.abort();
  }

  /**
   * 本当に消す（種類ごとの扱い → 置き場のフォルダ → 覚え書き）。同じものをいま消している途中なら、それが終わるのを待つだけ
   * （片付けと、利用者の「完全に消す」が重なったとき、種類ごとの扱いを 2 回流さないため。待つのは、親のチャットの行が、消し終えていない子より先に消えないように）
   */
  purge(item: StoredTrashItem): Promise<void> {
    const running = this.purging.get(item.id);
    if (running) return running;
    const work = this.run(item).finally(() => this.purging.delete(item.id));
    this.purging.set(item.id, work);
    return work;
  }

  private async run(item: StoredTrashItem): Promise<void> {
    this.stopping.signal.throwIfAborted();
    await this.deps.handlerOf(item.kind)?.purge?.(item, this.stopping.signal);
    await fs.rm(path.join(this.deps.placeOf(item), item.id), { recursive: true, force: true });
    this.deps.items.remove(item.id);
  }

  /**
   * 3 日を待たずに、利用者が選んだものを完全に消す（ゴミ箱の行の「完全に消す」・「ゴミ箱を空にする」）。もうないもの（戻した・消えた）は飛ばし、
   * 消した数を返す（親のチャットと一緒に消えた子の行も数える）。1 つ消せなくても残りは消し、最後に最初の失敗を投げる
   */
  async purgeNow(ids: string[]): Promise<number> {
    const chosen = [...new Set(ids)].filter((id) => this.deps.items.get(id));
    let failure: unknown = null;
    for (const id of chosen) {
      const item = this.deps.items.get(id);
      if (!item) continue;
      try {
        await this.purge(item);
      } catch (e) {
        failure ??= e;
      }
    }
    if (failure) throw failure;
    return chosen.filter((id) => !this.deps.items.get(id)).length;
  }
}
