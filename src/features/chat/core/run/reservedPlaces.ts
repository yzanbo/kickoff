// 作業場所を移す予約が使う名前と場所: 同じ名前の予約を断る・元のブランチと移す先を消させない（moveBases が聞く）・元の名前が変わったら、予約もついていく
import { localRef } from "@shared/foundation/worktreeBase";
import { newWorktreeLabel, type ReservedPlace, type ReservedRow } from "@shared/chat/reservation";
import { Conflict } from "@/foundation/core/errors";
import type { RunShell } from "./shell";

export function reservedPlaces(shell: RunShell, rowOf: (chatId: number) => ReservedRow | null) {
  const { store } = shell.deps;

  /** まだ移っていない予約のすべて（読み込んでいないチャットのものも） */
  const waitingRows = () => store.outbox.reservations().flatMap(({ chatId, row: { move } }) => (move.stage === "moved" ? [] : [{ chatId, move }]));

  return {
    /** ほかの予約が、同じ名前のワークツリーを作ろうとしていないか（macOS のフォルダは大文字・小文字を分けない） */
    requireFreeName(to: ReservedPlace, own: number | null): void {
      if (to.kind !== "new" || to.path === null) return;
      const folder = to.path.toLowerCase();
      const taken = waitingRows().some(({ chatId, move }) => chatId !== own && move.to.kind === "new" && move.to.path?.toLowerCase() === folder);
      if (taken) throw new Conflict(`「${to.branch}」は、ほかの予約で使っています。別の名前にしてください`);
    },

    /** 予約が使うブランチ（元に選んだものと、取り出す・作りかけのもの。まだ移っていない予約だけ） */
    rowBases: (): { chatId: number; ref: string }[] =>
      waitingRows().flatMap(({ chatId, move: { to, work } }) => [
        ...(to.base?.kind === "branch" ? [{ chatId, ref: to.base.ref }] : []),
        ...(to.kind === "new" && to.branch !== null && (work !== null || to.base?.kind === "checkout") ? [{ chatId, ref: localRef(to.branch) }] : []),
      ]),

    /** 元に選んだブランチの名前が変わったら、予約も新しい名前にする */
    renameRowBase(chatId: number, from: string, to: string): void {
      const row = rowOf(chatId);
      if (row?.move.to.base?.kind !== "branch" || row.move.to.base.ref !== from) return;
      const base = { kind: "branch", ref: to } as const;
      shell.dispatch(chatId, { type: "reserved_progress", id: row.id, patch: { to: { ...row.move.to, base, label: newWorktreeLabel(row.move.to.branch ?? "", base) } } });
    },

    plannedFolders: () => waitingRows().flatMap(({ chatId, move }) => (move.to.path === null ? [] : [{ chatId, folder: move.to.path, newBranch: move.to.kind === "new" ? move.to.branch : null }])),
  };
}
