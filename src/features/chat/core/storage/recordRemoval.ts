// 使用容量の画面から、チャットの記録を消す（確かめに出す失うものと、消す手順）
import { formatTaskNumber, isClosedState, TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { RefusalReason, ReservedRow } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import type { StorageCheckNote } from "@shared/storage/types";
import { refusalOf, type ClearReservationDeps } from "@/features/chat/core/clearReservations";
import { removeFamily, type RemoveFamilyDeps } from "@/features/chat/core/sessions/removeFamily";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import type { StorageRemoveOutcome, StorageSource } from "@/features/storage/core/index";
import { purgeForStorage, type TrashApi } from "@/features/trash/core/index";
import type { ChatFamily } from "./familyModel";

export interface RecordRemovalDeps {
  store: RemoveFamilyDeps["store"] & Pick<ChatStoreDeps, "outbox">;
  runner: RemoveFamilyDeps["runner"];
  trashBin: Pick<TrashApi, "addRecord" | "items" | "purgeNow">;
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
  const trashed = families.reduce((sum, f) => sum + f.trashed_items, 0);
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

/** 予約のあるチャット（確かめのあとで増えた予約を、見せずに取り消さないための印） */
const markOf = (runner: Pick<ClearReservationDeps["runner"], "reservationOf">, family: ChatFamily<Chat>): string =>
  membersOf(family)
    .flatMap(({ id }) => runner.reservationOf(id)?.id ?? [])
    .toSorted()
    .join(" ");

export function recordRemoval(deps: RecordRemovalDeps, families: () => ChatFamily<Chat>[]): Required<Pick<StorageSource, "check" | "remove">> {
  const { store, runner, trashBin } = deps;
  return {
    check(ids) {
      const chosen = families().filter(({ root }) => ids.includes(String(root.id)));
      return {
        notes: recordNotes(deps, chosen),
        marks: Object.fromEntries(chosen.map((f) => [f.root.id, markOf(runner, f)])),
        frees: { purge: "待たずに消します。元には戻せません。消したあと、空きを少しずつ Mac に返します。毎日の控えの中には、入れ替わるまで（毎日使えば 3 日ほど）残ります。" },
      };
    },
    async remove(id, how, { seen, onTrashed, onPurging }): Promise<StorageRemoveOutcome> {
      const chat = store.chats.get(Number(id));
      if (!chat) return { kind: "gone" };
      const family = { root: chat, below: store.chats.descendants(chat.id), trashed_items: 0 };
      const blocked = blockedOf(runner, family);
      if (blocked) return { kind: "kept", reason: blocked };
      const known = new Set((seen ?? "").split(" "));
      if (markOf(runner, family).split(" ").some((r) => !known.has(r))) return { kind: "kept", reason: "確かめのあとで、作業場所を移す予約が入ったので残しました" };
      const { trashId, leftovers } = await removeFamily({ store, runner, trashBin }, chat, { cancelReservations: true });
      onTrashed();
      if (leftovers.length > 0) return { kind: "trashed", note: `ゴミ箱に入れました。予約の作りかけが残っています: ${leftovers.join(" / ")}` };
      return how === "trash" ? { kind: "trashed" } : purgeForStorage(trashBin, trashId, onPurging);
    },
  };
}
