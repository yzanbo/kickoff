// Kickoff の保存先の読み書きを止める決まり（SandboxPlan.store）の判定。包んだ砂場（acp/sandbox.ts）と、守りの砂場の説明（guard の sandboxDenied.ts）が同じものを使う
import { isInside } from "@/foundation/core/system/paths";
import type { StoreGuard } from "@/features/ai/core/providers/types";

/** その場所（実体のパス）が保存先の中で、例外（添付・ゴミ箱・kickoff-trash の置き場など）に入らないか。砂場は読みも書きも止める */
export function storeBlocks(store: StoreGuard | null | undefined, target: string): boolean {
  if (!store || !isInside(store.dir, target)) return false;
  return ![...store.readable, ...store.writable].some((dir) => isInside(dir, target));
}

/** その場所（実体のパス）を砂場が読ませないか（保存先の例外でない所か、見せないノートの置き場 deniedRead の中。書ける場所の中でも止める） */
export function readBlocked(store: StoreGuard | null | undefined, deniedRead: readonly string[], target: string): boolean {
  return storeBlocks(store, target) || deniedRead.some((dir) => isInside(dir, target));
}
