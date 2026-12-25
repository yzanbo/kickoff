import "./reservation.css";
import { GitBranch } from "lucide-react";
import type { QueueState } from "@shared/chat/chatLive";
import type { ReservedRow } from "@shared/chat/reservation";
import { overtakeNote, RESERVATION_BUSY_NOTE, reservationViewOf } from "@shared/chat/reservationView";
import { chatQueueApi } from "@/features/chat/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { confirm } from "@/foundation/ui/kit/ask";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { askRetry } from "./retryAsk";

/**
 * 作業場所を移す予約の様子と、進める・やめるボタン（送信待ちの行と、起動したときの確かめのダイアログで共通）。
 * 文とボタンの決まりは reservationViewOf（スマホと共通）。前に指示が残っていれば、移った先で動くことを確かめてから進める
 */
export function ReservationStrip({
  chatId,
  projectId,
  row,
  ahead,
  working,
  waiting,
}: {
  chatId: number;
  projectId: number;
  row: ReservedRow;
  /** 予約より前に並んでいる指示の数 */
  ahead: number;
  /** 別の指示が作業中か */
  working: boolean;
  /** 送信待ちの頭が待っている理由 */
  waiting: QueueState["waiting"];
}) {
  const action = useAction<"start" | "cancel">();
  const view = reservationViewOf(row, { queue: { waiting }, ahead, working });
  const start = () =>
    void action.run("start", async () => {
      const fix = view.start?.kind === "retry" ? await askRetry(projectId, row) : undefined;
      if (fix === null) return;
      const note = overtakeNote(ahead);
      if (note !== null && !(await confirm({ title: "先に移りますか？", message: `${note}。止めたまま残し、予約だけを先に動かします。`, confirmLabel: view.start?.label }))) return;
      await chatQueueApi("POST /api/chats/:chatId/reservation/start", { params: { chatId }, body: { id: row.id, confirmed: true, ...(fix ? { fix } : {}) } });
    });
  const cancel = (leave = false) => void action.run("cancel", () => chatQueueApi("POST /api/chats/:chatId/reservation/cancel", { params: { chatId }, body: { id: row.id, ...(leave ? { leave } : {}) } }));
  return (
    <div className="reservation-strip" role="status">
      <span className="reservation-icon" aria-hidden>
        {view.working ? <span className="spinner" /> : <GitBranch size={13} />}
      </span>
      <span className="reservation-text">
        {view.text}
        <ErrorText message={action.error ?? view.error ?? undefined} />
      </span>
      <span className="reservation-actions">
        {view.start && (
          <button type="button" className="btn btn-primary" data-size="sm" disabled={view.start.blocked || action.busy !== null} title={view.start.blocked ? RESERVATION_BUSY_NOTE : undefined} onClick={start}>
            {view.start.label}
          </button>
        )}
        {view.cancel !== null && (
          <button type="button" className="btn" data-size="sm" disabled={action.busy !== null} onClick={() => cancel()}>
            {view.cancel}
          </button>
        )}
        {view.leave !== null && (
          <button type="button" className="btn" data-size="sm" title="残っているかもしれないワークツリーと変更の場所を、会話に残します" disabled={action.busy !== null} onClick={() => cancel(true)}>
            {view.leave}
          </button>
        )}
      </span>
    </div>
  );
}
