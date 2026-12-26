// 使用容量の画面から、チャットの記録を消す（確かめに出す失うものと、消す手順）
import { formatTaskNumber, isClosedState, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { RefusalReason, ReservedRow } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { StorageCheckNote, StorageRemoveHow } from "@shared/storage/types";
import { refusalOf, type ClearReservationDeps } from "@/features/chat/core/clearReservations";
import { removeFamily, type RemoveFamilyDeps } from "@/features/chat/core/sessions/removeFamily";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { StorageRemoveOutcome, StorageSource } from "@/features/storage/core/index";
import { purgeForStorage, type TrashApi } from "@/features/trash/core/index";
import { chatFamilies, type ChatFamily } from "./familyModel";

export interface RecordRemovalDeps {
  store: RemoveFamilyDeps["store"] & Pick<ChatStoreDeps, "outbox">;
  runner: RemoveFamilyDeps["runner"];
  trashBin: Pick<TrashApi, "addRecord" | "items" | "purgeChosen">;
}

const BLOCKED: Record<RefusalReason, string> = {
  busy: "作業中なので消せません",
  preparing: "作業場所を用意している途中なので消せません",
  cancelling: "作業場所を移す予約を取りやめている途中なので消せません",
  held: "作業場所を片付けている途中なので消せません",
};

const membersOf = ({ root, below }: ChatFamily<Chat>): Chat[] => [root, ...below];

/** いま消せない理由（子チャットが作業中でも消せない） */
export function blockedOf(runner: Pick<ClearReservationDeps["runner"], "reservationOf" | "occupiedBy">, family: ChatFamily<Chat>): string | null {
  for (const { id } of membersOf(family)) {
    const reason = refusalOf(runner, id);
    if (reason) return BLOCKED[reason];
  }
  return null;
}

/** 予約で送る前だった文の行き先（取りやめたときの戻し方は run/returnDraft.ts。よそで始めた予約の文は、始めた機能が戻す） */
export function draftFate({ move }: Pick<ReservedRow, "move">, more: boolean): string | null {
  const { from_draft, new_chat, move_only, stage } = move;
  if (move_only) return null;
  if (from_draft === null) return new_chat ? "タスクなどから始めた予約の文は、始めた画面に戻ります" : "いまあるチャットの予約では、送る前の文も消えます";
  return stage === "moved" || more ? "待つ間に指示を足した新しいチャットの文は、ゴミ箱から戻すと入力欄に戻ります（完全に消すと消えます）" : "まだ始まっていない新しいチャットの文は、「新しいチャット」の画面に戻ります";
}

type CheckNotes = Pick<RecordRemovalDeps, "store" | "runner">;

function reservationNote({ store, runner }: CheckNotes, chats: readonly Chat[]): StorageCheckNote[] {
  const fates = new Set<string>();
  let count = 0;
  for (const { id } of chats) {
    const row = runner.reservationOf(id);
    if (!row) continue;
    count++;
    const box = store.outbox.get(id);
    const waiting = (box?.now.length ?? 0) + (box?.later.length ?? 0);
    const fate = draftFate(row, waiting > 1 || store.events.exists(id, { type: "user" }));
    if (fate) fates.add(fate);
  }
  return count === 0 ? [] : [{ tone: "warning", text: `作業場所を移す予約（${count} 件）は取り消します。タスクを頼んでいたら、頼む前の状態に戻ります。`, items: [...fates] }];
}

/** 消すと失うもの */
export function recordNotes(deps: CheckNotes, families: readonly ChatFamily<Chat>[]): StorageCheckNote[] {
  const chats = families.flatMap(membersOf);
  const below = families.reduce((sum, f) => sum + f.below.length, 0);
  const trashed = families.reduce((sum, f) => sum + f.trashed_items.length, 0);
  const pinned = chats.filter((c) => c.pinned).length;
  const tasks = new Set(chats.flatMap(({ task }) => (task && !isClosedState(task.state) ? [`${formatTaskNumber(task.number)} ${task.name}（${TASK_STATE_LABELS[task.state]}）`] : [])));
  const note = (text: string, tone: StorageCheckNote["tone"] = "info", items: string[] = []): StorageCheckNote => ({ tone, text, items });
  return [
    ...(tasks.size > 0 ? [note("終わっていないタスクのチャットが入っています。", "warning", [...tasks])] : []),
    ...(pinned > 0 ? [note(`固定したチャットが ${pinned} 件入っています。`, "warning")] : []),
    ...reservationNote(deps, chats),
    ...(below > 0 ? [note(`子チャット ${below} 個も一緒に消えます。`)] : []),
    ...(trashed > 0 ? [note(`完全に消すと、先にゴミ箱に入れた子チャット ${trashed} 件も、一緒に消えます。`)] : []),
    note("完全に消すと、AI の会話記録・添付・ファイルの控えのうち、ほかで使っていない分も消えます。"),
  ];
}

/** 確かめで見せたときの様子。見せていない予約・会話・子チャットを、断らずに消さないための印 */
interface RecordMark {
  reservations: string[];
  /** 一緒に消えるチャットと、その最後の記録（まだなければ null） */
  latest: [chatId: number, eventId: number | null][];
  /** 完全に消すと一緒に消える、先にゴミ箱に入れた子チャットの行 */
  trashed: string[];
}

const markOf = ({ store, runner }: CheckNotes, family: ChatFamily<Chat>): RecordMark => ({
  reservations: membersOf(family).flatMap(({ id }) => runner.reservationOf(id)?.id ?? []),
  latest: membersOf(family).map(({ id }) => [id, store.events.latestId(id)]),
  trashed: family.trashed_items,
});

/** 確かめのあとで増えたもの（なければ null。減っただけなら、見せたものの一部なので消してよい） */
function addedSince(seen: string | null, now: RecordMark, how: StorageRemoveHow): string | null {
  if (seen === null) return "失うものを確かめられなかったので残しました";
  const before = JSON.parse(seen) as RecordMark;
  if (now.reservations.some((id) => !before.reservations.includes(id))) return "確かめのあとで、作業場所を移す予約が入ったので残しました";
  const latest = new Map(before.latest);
  if (now.latest.some(([id]) => !latest.has(id))) return "確かめのあとで、子チャットが増えたので残しました";
  if (how === "purge" && now.trashed.some((id) => !before.trashed.includes(id))) return "確かめのあとで、子チャットがゴミ箱に入ったので残しました";
  return now.latest.some(([id, event]) => latest.get(id) !== event) ? "確かめのあとで、会話が進んだので残しました" : null;
}

/** 確かめのあとで見つからなくなったチャット。ほかの画面からゴミ箱に入ったものは、まだ容量を使っている */
function goneOf({ chats }: Pick<ChatStoreDeps, "chats">, id: number, how: StorageRemoveHow): StorageRemoveOutcome {
  if (chats.trashIdOf(id) === null) return { kind: "gone" };
  return how === "trash" ? { kind: "trashed" } : { kind: "trashed", note: "確かめのあとでゴミ箱に入ったので、ゴミ箱に残っています" };
}

export function recordRemoval(deps: RecordRemovalDeps, families: () => ChatFamily<Chat>[]): Required<Pick<StorageSource, "check" | "remove">> {
  const { store, runner, trashBin } = deps;
  return {
    check(ids) {
      const chosen = families().filter(({ root }) => ids.includes(String(root.id)));
      return {
        notes: recordNotes(deps, chosen),
        marks: Object.fromEntries(chosen.map((f) => [f.root.id, JSON.stringify(markOf(deps, f))])),
        frees: { purge: "待たずに消します。元には戻せません。消したあと、空きを少しずつ Mac に返します。毎日の控えの中には、入れ替わるまで（毎日使えば 3 日ほど）残ります。" },
      };
    },
    async remove(id, how, { seen, onTrashed }): Promise<StorageRemoveOutcome> {
      const chat = store.chats.get(Number(id));
      if (!chat) return goneOf(store, Number(id), how);
      const [family] = chatFamilies([{ ...chat, parent_chat_id: null }, ...store.chats.descendants(chat.id)], store.chats.trashedRows());
      const blocked = blockedOf(runner, family);
      if (blocked) return { kind: "kept", reason: blocked };
      const added = addedSince(seen, markOf(deps, family), how);
      if (added !== null) return { kind: "kept", reason: added };
      const { trashId, leftovers } = await removeFamily({ store, runner, trashBin }, chat, { cancelReservations: true });
      onTrashed(trashId);
      if (leftovers.length > 0) return { kind: "trashed", note: `ゴミ箱に入れました。予約の作りかけが残っています: ${leftovers.join(" / ")}` };
      return how === "trash" ? { kind: "trashed" } : purgeForStorage(trashBin, trashId);
    },
  };
}
