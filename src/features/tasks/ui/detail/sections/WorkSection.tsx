import "./WorkSection.css";
import { useId, type ReactNode } from "react";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { cx } from "@/foundation/ui/lib/cx";
import { DraftHoldArea, type HeldFold } from "./draftHold";
import { FlowItem } from "./FlowItem";
import { WORK_SECTION_LABELS, type FlowSection, type SectionHead } from "./workSectionModel";

const LOOK: FoldLook = { ...FOLD_ROW, head: cx(FOLD_ROW.head, "task-section-head"), name: "custom-group-name task-section-name" };

/**
 * 「作業の流れ」の欄 1 つ: 左に印、右に見出しと中身。見出しの右端に進みか未対応の数。いまの作業の欄は色付きの背景、中身がない欄は薄く出す。
 * fold が null なら、開くものがない欄（矢印のない見出しだけ）
 */
export function WorkSection({ section, head, fold, actions, children }: { section: FlowSection; head: SectionHead; fold: HeldFold | null; actions?: ReactNode; children?: ReactNode }) {
  const { note } = head;
  const markId = useId();
  const right = (
    <>
      {actions}
      {note && (
        <span className="task-section-note" data-tone={note.tone} data-tip={note.text}>
          {note.text}
        </span>
      )}
    </>
  );
  return (
    <FlowItem section={section} head={head} markId={markId}>
      {fold === null ? (
        <div className="task-section-head task-section-flat">
          <span className="task-section-name">{WORK_SECTION_LABELS[section]}</span>
          {right}
        </div>
      ) : (
        <>
          <FoldHead look={LOOK} label={WORK_SECTION_LABELS[section]} open={fold.open} onToggle={fold.toggle} describedBy={head.mark ? markId : undefined} actions={right} />
          <Collapse open={fold.open} indent>
            <DraftHoldArea hold={fold.hold}>{children}</DraftHoldArea>
          </Collapse>
        </>
      )}
    </FlowItem>
  );
}
