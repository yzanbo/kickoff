import { GripVertical } from "lucide-react";
import { isPinnedMove, type ReservedRow } from "@shared/chat/reservation";
import type { ReservationContext } from "@shared/chat/reservationView";
import { AttachmentPeek } from "@/features/attachments/ui";
import { useChatScreen } from "@/features/chat/ui";
import { MoveButtons } from "@/features/queue/ui/QueueMoves";
import { useQueueActions } from "@/features/queue/ui/queueContext";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { dragAttrs } from "@/foundation/ui/kit/drag/dragAttrs";
import { cx } from "@/foundation/ui/lib/cx";
import { ReservationStrip } from "./ReservationStrip";

/**
 * 送信待ちの中の、作業場所を移してから送る予約の行: 1 行目に様子とボタン、2 行目に移ったら送る文（移すだけの予約にはない）。
 * 用意に入るまでは、ほかの行と同じくつまみと ↑↓ で並べ替えられる。書き直す・まとめる・すぐ送るは出さない（文と移す先は、予約したときの組のまま送る）。
 * alone は、送信待ちをたたんでいるときに見出しの下に 1 つだけ出すとき（並べ替えは出さない）
 */
export function ReservationRow({ message: m, index: i, count, busy, queue, alone = false }: { message: ReservedRow; index: number; count: number; busy: boolean; queue: ReservationContext["queue"]; alone?: boolean }) {
  const { projectId } = useChatScreen();
  const { chatId, c, dnd } = useQueueActions();
  const movable = !alone && count > 1 && !isPinnedMove(m.move);
  const text = m.text || m.attachments.map((a) => a.name).join("、");
  return (
    <div className={cx("reservation-row", alone && "alone")} {...(alone ? {} : dragAttrs(dnd.rowMark(i), { source: dnd.drag?.id === m.id }))} onDragOver={(e) => !alone && dnd.overRow(e, i)} onDrop={alone ? undefined : dnd.drop}>
      {movable && (
        <span
          className="queued-grip"
          draggable
          title="ドラッグで並べ替え"
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", m.text);
            startDragGhost(e, { source: e.currentTarget.closest(".reservation-row"), count: 1, done: dnd.end });
            dnd.startMessage(m.id);
          }}
        >
          <GripVertical size={13} aria-hidden />
        </span>
      )}
      <div className="reservation-body">
        <ReservationStrip chatId={chatId} projectId={projectId} row={m} ahead={i} working={busy} queue={queue} />
        {!m.move.move_only && (
          <div className="reservation-message">
            <span className="reservation-note">{m.move.stage === "moved" ? "送る文" : "移ったら送ります"}</span>
            <AttachmentPeek attachments={m.attachments} />
            {m.gate && <span className="queued-gate-tag tag">{m.gate.label}</span>}
            <span className="queued-text" title={text}>
              {text}
            </span>
          </div>
        )}
      </div>
      {movable && <MoveButtons at={i} last={count - 1} onMove={(to) => void c.run({ op: "move", ids: [m.id], to: { index: to } })} />}
    </div>
  );
}
