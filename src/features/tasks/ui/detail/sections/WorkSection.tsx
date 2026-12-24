import "./WorkSection.css";
import { Check, ListChecks, MessageSquareWarning, PencilRuler, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { cx } from "@/foundation/ui/lib/cx";
import { DraftHoldArea, type HeldFold } from "./draftHold";
import { WORK_SECTION_LABELS, type SectionHead, type WorkSection as WorkSectionId } from "./workSectionModel";

const ICONS: Record<WorkSectionId, LucideIcon> = {
  spec_review: MessageSquareWarning,
  design: PencilRuler,
  impl: ListChecks,
  impl_review: MessageSquareWarning,
  review_fix: ListChecks,
};

const LOOK: FoldLook = { ...FOLD_ROW, head: cx(FOLD_ROW.head, "task-section-head"), name: "custom-group-name task-section-name" };

/** 作業の欄 1 つの見出しと入れ物: 名前のすぐ後ろに印（済み・いまの作業）、右端に進みか未対応の数。いまの作業の欄は色付きの背景、中身がない欄は薄く出す */
export function WorkSection({ section, head, fold, actions, children }: { section: WorkSectionId; head: SectionHead; fold: HeldFold; actions?: ReactNode; children: ReactNode }) {
  const { mark, note, faded } = head;
  return (
    <div className={cx(FOLD_ROW.wrap, "task-section")} data-current={mark === "current" || undefined} data-faded={faded || undefined}>
      <FoldHead
        look={LOOK}
        icon={ICONS[section]}
        label={
          <>
            {WORK_SECTION_LABELS[section]}
            {mark === "done" && <Check className="task-section-done" size={13} strokeWidth={3} role="img" aria-label="済み" />}
            {mark === "current" && <span className="task-section-current" role="img" aria-label="いまの作業" />}
          </>
        }
        open={fold.open}
        onToggle={fold.toggle}
        actions={
          <>
            {actions}
            {note && (
              <span className="task-section-note" data-tone={note.tone}>
                {note.text}
              </span>
            )}
          </>
        }
      />
      <Collapse open={fold.open} indent>
        <DraftHoldArea hold={fold.hold}>{children}</DraftHoldArea>
      </Collapse>
    </div>
  );
}
