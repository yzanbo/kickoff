import "./WorkSection.css";
import type { ReactNode } from "react";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { DraftHoldArea, useHeldFold } from "./draftHold";

/**
 * いま見なくてよいものを 1 行に畳むまとまり（済んだ指摘・済んだステップ・観点）。初めは畳み、開閉は場所ごとに覚える（foldKey は taskFoldKeys の doneFoldKey）。
 * note は右端の数（「3」「2/4」）
 */
export function DoneFold({ label, note, foldKey, children }: { label: string; note: string; foldKey: string; children: ReactNode }) {
  const fold = useHeldFold(useFold("tasks", foldKey, { defaultOpen: false }));
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-done-fold" label={label} open={fold.open} onToggle={fold.toggle} actions={<span className="task-section-note">{note}</span>}>
      <DraftHoldArea hold={fold.hold}>{children}</DraftHoldArea>
    </FoldSection>
  );
}
