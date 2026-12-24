import type { ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import { ACTOR_LABELS, CANDIDATE_STATE_LABELS, type CandidateItem, type TaskProposal } from "@shared/tasks/types";
import { FoldSection } from "@/foundation/ui/kit/FoldHead";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { TaskStateBadge } from "@/features/chat/ui";
import { allCandidates, type CandidateFolderView, type CandidateView } from "@/features/tasks/ui/boardModel";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { candidateHasPending, proposalsByCandidate } from "@/features/tasks/ui/proposal/proposalModel";
import { usePendingProposals } from "@/features/tasks/ui/stores";
import { candidateRowTip } from "./candidateRowModel";
import { foldKey } from "./foldModel";
import { FOLD_GROUP, PendingMark } from "./TaskListSections";
import { AddCandidateButton } from "./TaskListTabs";
import type { TaskListState } from "./useTaskList";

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

/** フォルダの行と中身（畳める。右端に「＋」と右クリック。空でも出す）。中のフォルダも同じ形で入れ子にする */
function FolderSection({ s, folder, row }: { s: TaskListState; folder: CandidateFolderView; row: (item: CandidateItem) => ReactNode }) {
  const { heading } = folder;
  const key = foldKey.heading(s.projectId, heading);
  return (
    <FoldSection
      look={FOLD_GROUP}
      icon={Folder}
      label={folder.name}
      count={folder.count}
      open={s.isOpen(key)}
      onToggle={() => s.toggle(key)}
      actions={<AddCandidateButton s={s} heading={heading} />}
      onContextMenu={(e) => s.menu.open(e, { kind: "folder", heading })}
    >
      {folder.folders.map((f) => (
        <FolderSection key={f.heading} s={s} folder={f} row={row} />
      ))}
      {folder.items.map(row)}
      {folder.folders.length === 0 && folder.items.length === 0 && <p className="task-list-note muted small">候補はありません</p>}
    </FoldSection>
  );
}

/** 候補の一覧（フォルダ → 直下の候補 → 済んだ候補・やめた候補（はじめ畳む））。押されていない確かめのある候補があるときだけ、まだ押されていない確かめを読む */
export function CandidateList({ s, candidates }: { s: TaskListState; candidates: CandidateView }) {
  const { projectId } = s;
  const pending = proposalsByCandidate(usePendingProposals(projectId, candidateHasPending(allCandidates(candidates))).data ?? []);
  const row = (item: CandidateItem) => <CandidateRow key={item.path} s={s} item={item} proposals={pending.get(item.path)} />;
  const closedKey = foldKey.closed(projectId);
  return (
    <>
      {candidates.folders.map((f) => (
        <FolderSection key={f.heading} s={s} folder={f} row={row} />
      ))}
      {candidates.items.map(row)}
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
