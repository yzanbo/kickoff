import "./ChatStateCounts.css";
import { stateCountsText } from "@shared/chat/stateLooks";
import { inStateOrder } from "@shared/chat/stateOrder";
import type { AgentState } from "@shared/chat/types";
import { StatusSlot } from "./StatusSlot";

/** 数を出す状態（印を出す順は全体の並び。既読は数えない） */
const SHOWN_STATES = inStateOrder(["running", "needs_input", "unread", "failed"]);

/**
 * 畳んだチャットのまとまりの見出しに出す、状態ごとの数（行の先頭と同じ印と数。閉じていても、中のチャットが動いている・答えを待っているのが分かるように）。
 * 数える状態がどれも 0 なら何も出さない。label は何の様子か（「子チャットの様子」）
 */
export function ChatStateCounts({ counts, label }: { counts: Readonly<Record<AgentState, number>>; label: string }) {
  const states = SHOWN_STATES.filter((state) => counts[state] > 0);
  if (states.length === 0) return null;
  const text = `${label}: ${stateCountsText(counts, states)}`;
  return (
    <span className="chat-state-counts" title={text} aria-label={text} role="img">
      {states.map((state) => (
        <span key={state} className="chat-state-count">
          <StatusSlot state={state} />
          {counts[state]}
        </span>
      ))}
    </span>
  );
}
