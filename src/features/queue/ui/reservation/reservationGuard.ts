// 予約（作業場所を移してから送る行）に響く送信待ちの操作を、確かめてから通す（行のボタン・ドラッグ・メニューのどこから頼んでも同じ）
import { overtakeNote } from "@shared/chat/reservationView";
import { confirm } from "@/foundation/ui/kit/ask";
import type { QueueController, QueueView } from "@/features/queue/ui/queueController";
import { overtakenBy, sentBeforeMove } from "./reservationModel";

/** viewOf: 頼んだ時点で画面に出ている並び */
export function guardReservation(c: QueueController, viewOf: () => QueueView): QueueController {
  return {
    ...c,
    run: async (command, failed) => {
      const note = overtakeNote(overtakenBy(viewOf(), command));
      if (note !== null && !(await confirm({ title: "予約を先に動かしますか？", message: `${note}。`, confirmLabel: "並べ替える" }))) return false;
      return c.run(command, failed);
    },
    send: async (body) => {
      const ids = body.mode === "in_order" ? [] : (body.ids ?? []);
      if (sentBeforeMove(viewOf().messages, ids) && !(await confirm({ title: "作業場所を移す前に送りますか？", message: "予約より先に送るので、移る前の場所で動きます。", confirmLabel: "すぐ送る" }))) return false;
      return c.send(body);
    },
  };
}
