// チャットの使用容量（設定の「ストレージ」）: チャットの記録・まだ Mac に返していない空き・使用中のデータベースの残り・ファイルの控え。
// 記録も空きも同じ DB のファイルの中にあるので、2 回数えないよう、データベースの残りから引く
import { formatBytes } from "@shared/foundation/text/bytes";
import { localDateOf } from "@shared/foundation/localDate";
import { formatTaskNumber, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import { chatName, type Chat } from "@shared/chat/types";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { emptyMeasured, MEASURE_COST, measurePlaces, storageRow, type StorageApi, type StorageListing, type StorageSource } from "@/features/storage/core/index";
import type { Kernel } from "@/foundation/core/kernel";
import type { ReclaimState } from "@/foundation/core/db/reclaim";
import { chatFamilies, type ChatFamily } from "./familyModel";
import { blockedOf, recordRemoval, type RecordRemovalDeps } from "./recordRemoval";
import { recordSizes } from "./recordSizes";

export interface ChatStorageDeps {
  store: RecordRemovalDeps["store"] & Pick<ChatStoreDeps, "projects">;
  runner: RecordRemovalDeps["runner"];
  trashBin: RecordRemovalDeps["trashBin"];
  /** まとめて消す間、ファイルの控えの片付けをためる */
  holdSnapshotSweep(): () => Promise<void>;
  /** ファイルの控えの置き場 */
  snapshotsDir: string;
}

const familiesOf = ({ chats }: Pick<ChatStoreDeps, "chats">) => chatFamilies(chats.list({ includeArchived: true }), chats.trashedRows());

export function registerChatStorage(k: Pick<Kernel, "db" | "reclaim">, storage: StorageApi, deps: ChatStorageDeps): void {
  for (const source of [recordsSource(deps), freeSource(k), databaseSource(k)]) storage.register(source);
  storage.register({ id: "chat.snapshots", kind: "snapshots", cost: MEASURE_COST.large, ...measurePlaces(() => ({ all: [deps.snapshotsDir] })) });
}

function recordsSource(deps: ChatStorageDeps): StorageSource {
  return {
    id: "chat.records",
    kind: "chats",
    cost: MEASURE_COST.data,
    async measure(m) {
      const sizes = await recordSizes(m);
      const sum = emptyMeasured();
      for (const { root, below } of familiesOf(deps.store)) {
        const bytes = [root, ...below].reduce((all, c) => all + (sizes.get(c.id) ?? 0), 0);
        sum.bytes += bytes;
        sum.items[root.id] = { bytes, freeable: null, disk: null };
      }
      return sum;
    },
    list: () => ({ items: familiesOf(deps.store).map((family) => recordRow(deps, family)) }),
    ...recordRemoval(deps, () => familiesOf(deps.store)),
    holdCleanup: deps.holdSnapshotSweep,
    affects: ["aiTools", "uploads", "snapshots", "database"],
  };
}

function recordRow({ store, runner }: ChatStorageDeps, family: ChatFamily<Chat>): StorageListing["items"][number] {
  const { root, below, trashed_items } = family;
  const active = [root, ...below].map((c) => c.active_at).toSorted().at(-1)!;
  const { task } = root;
  return storageRow(String(root.id), chatName(root, "ui"), {
    facts: [
      store.projects.get(root.project_id)?.name ?? "",
      `最後に動いた日 ${localDateOf(new Date(active))}`,
      task ? `${formatTaskNumber(task.number)} ${task.name}（${TASK_STATE_LABELS[task.state]}）` : "",
      below.length > 0 ? `子チャット ${below.length} 個も一緒` : "",
      trashed_items.length > 0 ? `ほかにゴミ箱に ${trashed_items.length} 件` : "",
      root.archived_at === null ? "" : "アーカイブ済み",
    ].filter(Boolean),
    blocked: blockedOf(runner, family),
  });
}

/** 空きを返していない理由 */
const FREE_REASONS: Record<ReclaimState, string> = {
  idle: "少ないので、次の記録に使います",
  queued: "このあと、少しずつ Mac に返します",
  running: "少しずつ Mac に返しています",
  waiting: "ほかの読み書きが済んだら、続きを Mac に返します",
  held: "データベースの壊れを見つけたので、返すのを止めています",
  no_space: "ディスクの空きが足りないので、まだ Mac に返せません",
  unsupported: "データベースを詰め直せていないので、まだ Mac に返せません。次に Kickoff を起動したときに、もう一度試します",
  failed: "Mac に返せませんでした。次に Kickoff を起動したときに、もう一度試します",
};

function freeSource({ reclaim }: Pick<Kernel, "reclaim">): StorageSource {
  return {
    id: "chat.free",
    kind: "chats",
    cost: MEASURE_COST.quick,
    measure: async () => {
      const { freeBytes } = reclaim.status();
      return { ...emptyMeasured(), bytes: freeBytes, items: { free: { bytes: freeBytes, freeable: null, disk: null } } };
    },
    // 大きさも理由と同じく、いまの値にする（測ったときの大きさでは、返し終えたあとの理由と食い違う）
    list() {
      const { state, freeBytes } = reclaim.status();
      return { items: [], notes: freeBytes > 0 ? [`消したあとの空きが、まだ ${formatBytes(freeBytes)} あります: ${FREE_REASONS[state]}。`] : [] };
    },
  };
}

function databaseSource({ db, reclaim }: Pick<Kernel, "db" | "reclaim">): StorageSource {
  const file = db.location();
  const files = file === null ? [] : ["", "-wal", "-shm"].map((part) => `${file}${part}`);
  return {
    id: "chat.database",
    kind: "database",
    cost: MEASURE_COST.data,
    roots: () => files,
    async measure(m) {
      const sum = emptyMeasured();
      for (const part of files) sum.bytes += (await m.folder(part)).bytes;
      const records = [...(await recordSizes(m)).values()].reduce((all, bytes) => all + bytes, 0);
      sum.bytes = Math.max(0, sum.bytes - records - reclaim.status().freeBytes);
      return sum;
    },
  };
}
