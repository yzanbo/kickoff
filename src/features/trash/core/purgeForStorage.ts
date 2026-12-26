// ゴミ箱のものを、使用容量の画面（storage）から待たずに完全に消す
import { errorMessage } from "@shared/foundation/errors";
import { TRASH_KEPT_REASON_LABELS } from "@shared/trash/types";
import type { StorageRemoveOutcome } from "@/features/storage/core/index";
import type { StoredTrashItem } from "./db/trash";
import type { PurgeOutcome } from "./kinds";
import type { TrashService } from "./service";

/** 消し始めたあとで止まった件（中身が欠けているので戻せない。残りはゴミ箱の片付けが、印を見て続きから消す） */
const HALF_PURGED = "途中まで消しました。元に戻せません。残りは自動で消します";
const MORE_ALONG = "確かめのあとで、一緒に消えるものが増えたので残しました";
const RELEASED = "使われているので、消さずにゴミ箱から外しました";

type Bin = Pick<TrashService, "items" | "purgeChosen">;

export interface ChosenPurge {
  signal: AbortSignal;
  onDone(id: string, outcome: StorageRemoveOutcome): void;
  /** 見せていないものまで一緒に消えるか（消す直前に聞く） */
  grown?(item: StoredTrashItem): boolean;
}

/** 消そうとした 1 件の結果。消し始める前に失敗したらゴミ箱に残り、始めたあとなら続きは片付けに任せる */
function outcomeOf(trashBin: Bin, id: string, outcome: PurgeOutcome | undefined, error: unknown): StorageRemoveOutcome {
  if (outcome?.kind === "released") return { kind: "kept", reason: RELEASED };
  const left = trashBin.items.get(id);
  if (!left) return { kind: "purged" };
  const why = outcome?.kind === "kept" ? TRASH_KEPT_REASON_LABELS[outcome.reason] : error === undefined ? "" : errorMessage(error);
  const reason = why ? `（${why}）` : "";
  return left.purge_started_at === null ? { kind: "trashed", note: `完全に消せなかったので、ゴミ箱に残っています${reason}` } : { kind: "kept", reason: `${HALF_PURGED}${reason}`, partly: "resuming" };
}

/**
 * まとめて消す（互いに参照し合う会話は、1 件ずつ渡すと残し合って消えない）。もうなければ gone。
 * 止められて試さなかったものは、答えに入れない
 */
export async function purgeAllForStorage(trashBin: Bin, ids: readonly string[], { signal, onDone, grown }: ChosenPurge): Promise<Map<string, StorageRemoveOutcome>> {
  const results = new Map<string, StorageRemoveOutcome>(ids.flatMap((id) => (trashBin.items.get(id) ? [] : [[id, { kind: "gone" }]])));
  const present = ids.filter((id) => !results.has(id));
  const refuse = (item: StoredTrashItem) => {
    if (!grown?.(item)) return false;
    results.set(item.id, { kind: "kept", reason: MORE_ALONG });
    return true;
  };
  const { outcomes, failures } = await trashBin.purgeChosen(present, { signal, onPurged: (id) => onDone(id, { kind: "purged" }), refuse });
  for (const id of present) {
    // 残したあとで、一緒に選んだプロジェクトごと消えたものは、消えたものとする
    if (results.has(id) && trashBin.items.get(id)) continue;
    const outcome = outcomes.get(id);
    const failure = failures.find((f) => f.item.id === id);
    if (signal.aborted && !outcome && !failure && trashBin.items.get(id)) continue;
    results.set(id, outcomeOf(trashBin, id, outcome, failure?.error));
  }
  return results;
}

/** ゴミ箱に入れたばかりの 1 件を消す（始めたら、終わるまで待つ） */
export async function purgeForStorage(trashBin: Bin, id: string): Promise<StorageRemoveOutcome> {
  const results = await purgeAllForStorage(trashBin, [id], { signal: new AbortController().signal, onDone: () => {} });
  return results.get(id) ?? { kind: "gone" };
}
