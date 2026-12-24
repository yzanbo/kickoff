import { BellDot, FileText, Folder } from "lucide-react";
import { ACTOR_LABELS, CANDIDATE_STATE_LABELS, type CandidateItem, type TaskProposal } from "@shared/tasks/types";
import { FoldSection, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { TaskStateBadge } from "@/features/chat/ui";
import type { CandidateView } from "@/features/tasks/ui/boardModel";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { candidateHasPending, proposalsByCandidate } from "@/features/tasks/ui/proposal/proposalModel";
import { usePendingProposals } from "@/features/tasks/ui/stores";
import { candidateRowTip } from "./candidateRowModel";
import { AddCandidateButton } from "./TaskListTabs";
import { foldKey } from "./foldModel";
import type { TaskListState } from "./useTaskList";

/** 大グループ・フォルダ・取り込み待ちの見出し（薄い背景と太字。状態の小見出し FOLD_ROW より強い） */
export const FOLD_GROUP: FoldLook = { wrap: "row-section", head: "custom-group-head tasks-group-head", name: "custom-group-name", count: "custom-group-count", iconSize: 13 };

/** 押されていない確かめの印（AI が出した確かめがまだ押されていない。右に置き、左端のチャットの「回答待ち」の点と同じ色でも形を分けるため点付きのベル） */
export function PendingMark({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="task-row-mark task-row-pending" data-state="needs-input" data-tip={`AI の確かめが ${count} 件あります（押すまで待っています）`}>
      <BellDot size={13} aria-label={`AI の確かめが ${count} 件あります`} />
    </span>
  );
}

/**
 * タスク候補の行（左端にファイルのアイコン・名前。AI が入れた候補は AI のバッジ・押されていない確かめのベル、完了・取消はバッジ。乗せると記録（誰が・いつ入れた・変えた）と取消の理由）。候補には 1 件の画面がないので、
 * AI の確かめが待っていれば行の下にそのカードを出して、ここで押せるようにする
 */
function CandidateRow({ s, item, proposals }: { s: TaskListState; item: CandidateItem; proposals: readonly TaskProposal[] | undefined }) {
  return (
    <>
      <button
        type="button"
        className="list-item task-row"
        data-tip={candidateRowTip(item, formatDayTime)}
        onClick={() => s.openCandidate(item)}
        onContextMenu={(e) => s.menu.open(e, { kind: "candidate", item })}
      >
        <span className="task-row-lead muted">
          <FileText size={13} aria-hidden />
        </span>
        <span className="task-row-main">
          <span className="task-row-name">{item.name}</span>
        </span>
        {item.added_by === "ai" && <Tag className="task-row-ai">{ACTOR_LABELS.ai}</Tag>}
        <PendingMark count={item.pending_proposals} />
        {item.state !== "open" && <TaskStateBadge state={item.state === "done" ? "done" : "cancelled"} label={CANDIDATE_STATE_LABELS[item.state]} />}
      </button>
      {proposals && (
        <div className="task-candidate-proposals">
          {proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} showTarget={false} />
          ))}
        </div>
      )}
    </>
  );
}

/** 候補の一覧（直下の候補 → フォルダごと（畳める・右端に「＋」と右クリック。空でも出す）→ 済んだ候補・やめた候補（はじめ畳む））。押されていない確かめのある候補があるときだけ、まだ押されていない確かめを読む */
export function CandidateList({ s, candidates }: { s: TaskListState; candidates: CandidateView }) {
  const { projectId } = s;
  const all = [...candidates.loose, ...candidates.headings.flatMap((h) => h.items), ...candidates.closed];
  const pending = proposalsByCandidate(usePendingProposals(projectId, candidateHasPending(all)).data ?? []);
  const row = (item: CandidateItem) => <CandidateRow key={item.path} s={s} item={item} proposals={pending.get(item.path)} />;
  const closedKey = foldKey.closed(projectId);
  return (
    <>
      {candidates.loose.map(row)}
      {candidates.headings.map(({ heading, items }) => {
        const key = foldKey.heading(projectId, heading);
        return (
          <FoldSection
            key={heading}
            look={FOLD_GROUP}
            icon={Folder}
            label={heading}
            count={items.length}
            open={s.isOpen(key)}
            onToggle={() => s.toggle(key)}
            actions={<AddCandidateButton s={s} heading={heading} />}
            onContextMenu={(e) => s.menu.open(e, { kind: "folder", heading })}
          >
            {items.length === 0 ? <p className="task-list-note muted small">候補はありません</p> : items.map(row)}
          </FoldSection>
        );
      })}
      {candidates.closed.length > 0 && (
        <FoldSection
          look={FOLD_GROUP}
          wrapClassName="tasks-group-closed"
          label="済んだ候補・やめた候補"
          count={candidates.closed.length}
          open={s.isOpen(closedKey, false)}
          onToggle={() => s.toggle(closedKey, false)}
        >
          {candidates.closed.map(row)}
        </FoldSection>
      )}
    </>
  );
}
