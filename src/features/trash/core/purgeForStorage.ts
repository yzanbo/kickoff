// ゴミ箱の 1 件を、使用容量の画面（storage）から待たずに完全に消す
import { errorMessage } from "@shared/foundation/errors";
import { TRASH_KEPT_REASON_LABELS } from "@shared/trash/types";
import type { StorageRemoveOutcome } from "@/features/storage/core/index";
import type { TrashService } from "./service";

/** 消し始めたあとで止まった件（中身が欠けているので戻せない。残りはゴミ箱の片付けが、印を見て続きから消す） */
const HALF_PURGED = "途中まで消しました。元に戻せません。残りは自動で消します";

/** もうなければ gone。消し始める前に失敗したらゴミ箱に残り、始めたあとなら続きは片付けに任せる */
export async function purgeForStorage(trashBin: Pick<TrashService, "items" | "purgeNow">, id: string, onPurging: () => void): Promise<StorageRemoveOutcome> {
  if (!trashBin.items.get(id)) return { kind: "gone" };
  onPurging();
  let why = "";
  try {
    const { kept, released } = await trashBin.purgeNow([id]);
    if (released > 0) return { kind: "kept", reason: "使われているので、消さずにゴミ箱から外しました" };
    why = kept[0] ? TRASH_KEPT_REASON_LABELS[kept[0].reason] : "";
  } catch (e) {
    why = errorMessage(e);
  }
  const left = trashBin.items.get(id);
  if (!left) return { kind: "purged" };
  const reason = why ? `（${why}）` : "";
  return left.purge_started_at === null ? { kind: "trashed", note: `完全に消せなかったので、ゴミ箱に残っています${reason}` } : { kind: "kept", reason: `${HALF_PURGED}${reason}` };
}
