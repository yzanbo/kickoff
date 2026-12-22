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
  /** いま本当に消している途中のもの */
  private readonly purging = new Set<string>();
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
   * 本当に消す（種類ごとの扱い → 置き場のフォルダ → 覚え書き）。同じものをいま消している途中なら何もしない
   * （片付けと、利用者の「完全に消す」が重なったとき、種類ごとの扱いを 2 回流さないため）
   */
  async purge(item: StoredTrashItem): Promise<void> {
    if (this.purging.has(item.id)) return;
    this.stopping.signal.throwIfAborted();
    this.purging.add(item.id);
    try {
      await this.deps.handlerOf(item.kind)?.purge?.(item, this.stopping.signal);
      await fs.rm(path.join(this.deps.placeOf(item), item.id), { recursive: true, force: true });
      this.deps.items.remove(item.id);
    } finally {
      this.purging.delete(item.id);
    }
  }

  /**
   * 3 日を待たずに、利用者が選んだものを完全に消す（ゴミ箱の行の「完全に消す」・「ゴミ箱を空にする」）。もうないもの（戻した・消えた）は飛ばし、
   * 消した数を返す。1 つ消せなくても残りは消し、最後に最初の失敗を投げる
   */
  async purgeNow(ids: string[]): Promise<number> {
    let purged = 0;
    let failure: unknown = null;
    for (const id of new Set(ids)) {
      const item = this.deps.items.get(id);
      if (!item) continue;
      try {
        await this.purge(item);
        if (!this.deps.items.get(id)) purged++;
      } catch (e) {
        failure ??= e;
      }
    }
    if (failure) throw failure;
    return purged;
  }
}
