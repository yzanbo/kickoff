import type { ReviewSide } from "@shared/tasks/reviews";
import { TaskFindingRow } from "@/features/tasks/ui/detail/TaskFindingRow";
import { doneFoldKey } from "@/features/tasks/ui/detail/taskFoldKeys";
import { DoneFold } from "./DoneFold";
import { splitDoneFindings, type RoundFinding } from "./reviewSectionModel";

/** 指摘の並び: 残りの指摘 → 済んだ指摘（1 行に畳む）。scope は並べている所（回・手動登録）、listKey はその中のまとまり（部分ごとに分けて畳む） */
export function FindingList({
  projectId,
  number,
  side,
  scope,
  listKey = scope,
  findings,
}: {
  projectId: number;
  number: number;
  side: ReviewSide;
  scope: string;
  listKey?: string;
  findings: readonly RoundFinding[];
}) {
  const { left, done } = splitDoneFindings(findings);
  const rows = (list: readonly RoundFinding[]) => (
    <ul className="task-findings">
      {list.map((f) => (
        <TaskFindingRow key={f.finding.id} projectId={projectId} number={number} scope={scope} side={side} finding={f.finding} movedTo={f.movedTo} />
      ))}
    </ul>
  );
  return (
    <>
      {left.length > 0 && rows(left)}
      {done.length > 0 && (
        <DoneFold label="済んだ指摘" note={String(done.length)} foldKey={doneFoldKey(projectId, number, "findings", listKey)}>
          {rows(done)}
        </DoneFold>
      )}
    </>
  );
}
