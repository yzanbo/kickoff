import type { TaskDetail } from "@shared/tasks/types";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { pendingProposalsOf } from "@/features/tasks/ui/proposal/proposalModel";

/** AI が出した、まだ押されていない確かめ（知らせの下。チャットのカードと同じ部品で、ここでも押せる。押したら消え、記録に残る） */
export function TaskProposals({ detail }: { detail: TaskDetail }) {
  return (
    <>
      {pendingProposalsOf(detail).map((p) => (
        <ProposalCard key={p.id} proposal={p} showTarget={false} />
      ))}
    </>
  );
}
