import "./ProposalCard.css";
import { stepsIn } from "@shared/tasks/steps";
import { PROPOSAL_KIND_LABELS, TASK_TEXT_MAX, type TaskProposal } from "@shared/tasks/types";
import { Field } from "@/foundation/ui/kit/Field";
import { Tag } from "@/foundation/ui/kit/Tag";
import { TaskNumberChip } from "@/features/chat/ui";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { ClosingOptions, ProposalBody } from "./ProposalBody";
import { acceptBlock, asksReason, closesTask, candidateTargetName, proposalQuestion, proposalResultText } from "./proposalModel";
import { useProposalCard } from "./useProposalCard";

/** 見出しの印（AI が出し、人が押すもの。見るだけなのでバッジ） */
function Badge() {
  return <Tag className="task-proposal-badge">確かめ</Tag>;
}

/** 対象（タスクは番号のチップと名前、タスク候補は名前）。1 件の画面ではそのタスクなので出さない */
function Target({ proposal: p, name, project }: { proposal: TaskProposal; name: string | null; project: string | null }) {
  return (
    <span className="task-proposal-target">
      {p.task_number !== null && <TaskNumberChip className="task-number-chip" projectId={p.project_id} number={p.task_number} project={project} />}
      {name && <span className="task-proposal-target-name">{name}</span>}
    </span>
  );
}

/**
 * まだ押されていない確かめ: 問い・AI の一言・種類ごとの中身・取消の理由の欄（AI の下書き入り。空なら押せない）・
 * 完了と取消に添えるもの（アーカイブのチェック・ワークツリーを消す）・［〜にする］と［しない］
 */
function PendingProposal({ proposal: p, showTarget, project }: { proposal: TaskProposal; showTarget: boolean; project: string | null }) {
  const detail = useTaskDetail(p.project_id, p.task_number).data ?? null;
  const s = useProposalCard(p);
  const question = proposalQuestion(p, detail?.task ?? null, project);
  const block = acceptBlock(p, { reason: s.reason, steps: detail ? stepsIn(detail.steps, detail.task.round, "run").length : null });
  return (
    <div className="task-proposal card" role="group" aria-label={`AI の確かめ: ${question}`}>
      <div className="task-proposal-head">
        <Badge />
        <span className="task-proposal-question">{question}</span>
        {showTarget && p.task_number !== null && <Target proposal={p} name={detail?.task.name ?? null} project={project} />}
      </div>
      {p.note && <p className="task-proposal-text task-proposal-note">{p.note}</p>}
      <ProposalBody proposal={p} detail={detail} />
      {asksReason(p) && (
        <Field label="取消の理由">
          <textarea className="task-proposal-reason" value={s.reason} rows={3} maxLength={TASK_TEXT_MAX} disabled={s.busy} onChange={(e) => s.setReason(e.target.value)} />
        </Field>
      )}
      {closesTask(p) && detail && <ClosingOptions s={s} detail={detail} projectId={p.project_id} />}
      <div className="task-proposal-actions">
        <button type="button" className="btn btn-primary" data-size="sm" disabled={s.busy || block !== null} onClick={s.accept}>
          {PROPOSAL_KIND_LABELS[p.payload.kind]}
        </button>
        <button type="button" className="btn" data-size="sm" disabled={s.busy} onClick={s.reject}>
          しない
        </button>
        {block && <span className="task-proposal-hint muted">{block}</span>}
      </div>
    </div>
  );
}

/** 押したあとの 1 行（押した・しない・置き換わった・合わなくなった。タスクの 1 件は読まない） */
function ProposalResult({ proposal: p, showTarget, project }: { proposal: TaskProposal; showTarget: boolean; project: string | null }) {
  return (
    <div className="task-proposal-result" data-status={p.status}>
      <Badge />
      <span className="task-proposal-result-text muted">{proposalResultText(p)}</span>
      {showTarget && <Target proposal={p} name={p.candidate_path === null ? null : candidateTargetName(p.candidate_path, project)} project={project} />}
    </div>
  );
}

/**
 * 確かめのカード（チャットの行の下・1 件の画面・タスク候補の行の下で同じ）。まだ押されていなければ押せるカード、押したあとは結果の 1 行。
 * showTarget: 対象のタスク・候補を見出しに出す（チャットの行。1 件の画面・候補の行の下では、その対象なので出さない）。
 * project: 共通のチャットからほかのプロジェクトへ出した確かめで、番号・タスク候補の前に付けるプロジェクトの名前（「kickoff 0063」）
 */
export function ProposalCard({ proposal, showTarget, project = null }: { proposal: TaskProposal; showTarget: boolean; project?: string | null }) {
  return proposal.status === "pending" ? (
    <PendingProposal proposal={proposal} showTarget={showTarget} project={project} />
  ) : (
    <ProposalResult proposal={proposal} showTarget={showTarget} project={project} />
  );
}
