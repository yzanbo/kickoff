import "./PlaceNotes.css";
import { TriangleAlert } from "lucide-react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import type { PlaceNotice } from "./placeNoticeModel";

/** ［作業場所］の、選んだ行の下に出す知らせ: 始められない理由・気をつけること・変更を持っていくチェック（どれもなければ何も出さない） */
export function PlaceNotes({ notice, carry, onCarry }: { notice: PlaceNotice; carry: boolean; onCarry: (next: boolean) => void }) {
  const { blocked, waiting, notes } = notice;
  if (blocked === null && !waiting && notes.length === 0 && notice.carry === null) return null;
  return (
    <div className="task-place-notes" role="status">
      <ErrorText message={blocked ?? undefined} />
      {waiting && <p className="muted small">元の作業場所の変更を確かめています…</p>}
      {notes.map((note) => (
        <p key={note} className="task-place-note small">
          <TriangleAlert size={13} aria-hidden />
          <span>{note}</span>
        </p>
      ))}
      {notice.carry && (
        <>
          <label className={notice.carry.disabled ? "check disabled" : "check"}>
            <input type="checkbox" checked={carry} disabled={notice.carry.disabled} onChange={(e) => onCarry(e.target.checked)} />
            <span>{notice.carry.label}</span>
          </label>
          {notice.carry.notes.map((note) => (
            <p key={note} className="task-place-carry-note muted small">
              {note}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
