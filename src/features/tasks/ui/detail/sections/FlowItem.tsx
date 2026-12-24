import "./FlowItem.css";
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import { FLOW_MARK_LABELS, type FlowMark, type FlowSection, type SectionHead } from "./workSectionModel";

/** 印の中の形（● と ○ は CSS だけで描く） */
const SHAPES: Partial<Record<FlowMark, ReactNode>> = {
  done: <Check size={11} strokeWidth={3} aria-hidden />,
  cancelled: <X size={11} strokeWidth={3} aria-hidden />,
  left: "!",
  skipped: "–",
  unfinished: "–",
};

/** 「作業の流れ」の 1 つ（左の縦の線の上に印を置き、右に欄を置く）。markId は印の要素の id（見出しのボタンの説明に結ぶ） */
export function FlowItem({ section, head, markId, children }: { section: FlowSection; head: SectionHead; markId: string; children: ReactNode }) {
  const { mark, faded } = head;
  return (
    <div className="task-flow-item" data-section={section} data-mark={mark ?? undefined} data-faded={faded || undefined}>
      <div className="task-flow-rail">
        {mark && (
          <span id={markId} className="task-flow-mark" role="img" aria-label={FLOW_MARK_LABELS[mark]}>
            {SHAPES[mark]}
          </span>
        )}
      </div>
      <div className="task-flow-body">{children}</div>
    </div>
  );
}
