import "./ConnectionMarks.css";
import { CalendarClock, Lock, StickyNote } from "lucide-react";
import { isCheckDue } from "@shared/database/dbPrep";
import { localDateOf } from "@shared/foundation/localDate";
import type { DbConnection } from "@shared/database/types";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";

/**
 * 接続の行の名前の後ろの印: 読み取り専用・つないでいる（木・テーブル・SQL のタブの接続が開いている間）・手順ノートあり・確かめる日が来た。
 * ツールパネルの DB の木の接続の行と、全 DB の左の行で同じもの（どちらも右クリックで接続のメニュー）
 */
export function ConnectionMarks({ connection: c, connected }: { connection: DbConnection; connected: boolean }) {
  return (
    <>
      {c.read_only && (
        <span className="db-mark db-mark-lock" data-tip="読み取り専用（書く文は流しません）" aria-label="読み取り専用">
          <Lock size={11} aria-hidden />
        </span>
      )}
      {connected && (
        <span className="db-mark" data-tip="つないでいます（右クリックの「接続を切る」で切れます）" aria-label="つないでいます">
          <StatusDot tone="ok" />
        </span>
      )}
      {c.note_path && (
        <span className="db-mark db-mark-note" data-tip={`手順ノート: ${c.note_path}`} aria-label="手順ノートあり">
          <StickyNote size={11} aria-hidden />
        </span>
      )}
      {isCheckDue(c.check_on, localDateOf()) && (
        <span className="db-mark db-mark-check" data-tip={`確かめる日（${c.check_on}）が来ました${c.check_note ? `: ${c.check_note}` : ""}`} aria-label="確かめる日が来ました">
          <CalendarClock size={11} aria-hidden />
        </span>
      )}
    </>
  );
}
