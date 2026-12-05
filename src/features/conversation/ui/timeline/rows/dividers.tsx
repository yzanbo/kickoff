import { Eraser, FolderInput } from "lucide-react";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import { workplaceMoveLine } from "@shared/workplaceMove/workplaceMoves";
import { TranscriptHandoffChip } from "./TranscriptHandoff";

/** 送信待ちの「コンテキストを消去」で、ここから新しい会話にした境目（上の会話は AI に引き継いでいない） */
export function ContextClearedDivider({ event }: { event: ChatEventOf<"context_cleared"> }) {
  return (
    <div className="context-cleared-divider divider-label" id={`ev-${event.id}`} role="separator" aria-label="コンテキストを消去しました">
      <Eraser size={12} aria-hidden />
      <span>コンテキストを消去しました（ここから新しい会話）</span>
    </div>
  );
}

/**
 * 作業場所を移した区切り。これより上の発言への巻き戻し・分岐は記録で引き継ぐ（ファイルは控えから戻せる）。
 * 移しても会話を続けられない AI で新しい会話にしたときは、記録で引き継いだチップを真下に出す
 */
export function WorkplaceMovedDivider({ event }: { event: ChatEventOf<"workplace_moved"> }) {
  const divider = (
    <div className="workplace-moved-divider divider-label" role="separator" aria-label="作業場所を移しました">
      <FolderInput size={12} aria-hidden />
      <span>{workplaceMoveLine(event.data)}</span>
    </div>
  );
  return (
    <div id={`ev-${event.id}`}>
      {divider}
      {event.data.handoff_context !== undefined && (
        <TranscriptHandoffChip chatId={event.chat_id} eventId={event.id} context={event.data.handoff_context} reason="workplace" />
      )}
    </div>
  );
}
