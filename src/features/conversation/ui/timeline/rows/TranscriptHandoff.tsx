import "./TranscriptHandoff.css";
import { ScrollText } from "lucide-react";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import { TRANSCRIPT_HANDOFF_LABEL } from "@shared/chat/boundaries";
import { openKey, useTimelineOpen } from "@/features/chat/ui";

/** 記録で引き継いだわけ（チップの説明の頭。巻き戻し・分岐・子チャットは写せなかったから、作業場所の移動は AI が新しい作業場所で会話を続けられないから） */
const HANDOFF_REASONS = {
  uncopied: "ここまでの会話をそのまま写せなかったので",
  workplace: "この AI は作業場所を移すと会話を続けられないので",
} as const;

/**
 * 会話を記録で引き継いだ印のチップ（押すと、新しい会話に渡した会話の記録を開く）。そのまま写せたときは出さない。
 * 開閉は流れの見え方の店（行が仮想スクロールの外に出て戻っても開いたまま）
 */
export function TranscriptHandoffChip({
  chatId,
  eventId,
  context,
  reason = "uncopied",
}: {
  chatId: number;
  eventId: number;
  context: string;
  reason?: keyof typeof HANDOFF_REASONS;
}) {
  const [open, setOpen] = useTimelineOpen(chatId, openKey.transcript(eventId));
  return (
    <div className="transcript-handoff">
      <button
        type="button"
        className="transcript-handoff-chip"
        aria-expanded={open}
        title={
          open
            ? "渡した会話の記録をたたむ"
            : `${HANDOFF_REASONS[reason]}、Kickoff の記録（発言・返答・読んだファイル・コマンドと結果の頭）を新しい会話に渡しました。押すと渡した内容を見られます`
        }
        onClick={() => setOpen(!open)}
      >
        <ScrollText size={12} aria-hidden />
        {TRANSCRIPT_HANDOFF_LABEL}
      </button>
      {open && <pre className="transcript-handoff-body">{context}</pre>}
    </div>
  );
}

/** 記録での引き継ぎ（巻き戻し・分岐・子チャットで、会話をそのまま写せなかったところ）の行 */
export function TranscriptHandoffRow({ event }: { event: ChatEventOf<"transcript_handoff"> }) {
  return (
    <div id={`ev-${event.id}`}>
      <TranscriptHandoffChip chatId={event.chat_id} eventId={event.id} context={event.data.context} />
    </div>
  );
}
