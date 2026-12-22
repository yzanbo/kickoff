// ゴミ箱のものを本当に消す（3 日たったものの片付けと、利用者の「完全に消す」。TrashService の中で使う）
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { TrashKind } from "@shared/trash/types";
import type { StoredTrashItem, TrashStore } from "./db/trash";
import type { TrashKindHandler } from "./kinds";

export interface PurgerDeps {
  items: TrashStore;
  handlerOf(kind: TrashKind): TrashKindHandler | undefined;
  /** その件の中身を置いたフォルダ */
  placeOf(item: StoredTrashItem): string;
}

export class TrashPurger {
  /** いま本当に消している途中のものと、その終わり */
  private readonly running = new Map<string, Promise<void>>();

  constructor(private readonly deps: PurgerDeps) {}

  /**
   * 本当に消す（種類ごとの扱い → 置き場のフォルダ → 覚え書き）。同じものをいま消している途中なら、その終わりを待つ
   * （片付けと、利用者の「完全に消す」が重なったとき、種類ごとの扱いを 2 回流さず、消し終わる前に次へ進ませないため）
   */
  purge(item: StoredTrashItem): Promise<void> {
    const running = this.running.get(item.id);
    if (running) return running;
    const started = this.run(item).finally(() => this.running.delete(item.id));
    this.running.set(item.id, started);
    return started;
  }

  /** いま本当に消している途中か（途中で戻すと、戻したのに中身がないことになる） */
  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  private async run(item: StoredTrashItem): Promise<void> {
    await this.deps.handlerOf(item.kind)?.purge?.(item);
    await fs.rm(path.join(this.deps.placeOf(item), item.id), { recursive: true, force: true });
    this.deps.items.remove(item.id);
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

  /** before より前に入れたものを本当に消す（1 つ消せなくても残りは消す） */
  async purgeExpired(before: string): Promise<void> {
    for (const item of this.deps.items.expiredBefore(before)) {
      await this.purge(item).catch((e: unknown) => console.warn(`[trash] ${item.label} を消せませんでした: ${errorMessage(e)}`));
    }
  }
}
