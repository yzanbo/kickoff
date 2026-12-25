import type { MouseEvent, ReactNode } from "react";
import { FileText, Folder } from "lucide-react";
import { ACTOR_LABELS, CANDIDATE_STATE_LABELS, TASK_NAME_MAX, type CandidateItem, type TaskProposal } from "@shared/tasks/types";
import { FoldSection } from "@/foundation/ui/kit/FoldHead";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { TaskStateBadge } from "@/features/chat/ui";
import { allCandidates, type CandidateFolderView, type CandidateView } from "@/features/tasks/ui/boardModel";
import { candidateRowName, type CandidateEdit, type CandidateKind } from "@/features/tasks/ui/candidateEditModel";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { candidateHasPending, proposalsByCandidate } from "@/features/tasks/ui/proposal/proposalModel";
import { usePendingProposals } from "@/features/tasks/ui/stores";
import { candidateRowTip } from "./candidateRowModel";
import { foldKey } from "./foldModel";
import { FOLD_GROUP, PendingMark } from "./TaskListSections";
import { AddCandidateButton } from "./TaskListTabs";
import type { TaskListState } from "./useTaskList";

/** その行の名前を書いている途中なら、その入力 */
const editOf = (s: TaskListState, kind: CandidateKind, path: string): CandidateEdit | null => (s.edit.editing?.kind === kind && s.edit.editing.path === path ? s.edit.editing : null);

/** 右クリックのメニューを出さない所（書いている行・確かめのカード）: 空いている所のメニューも開かないように、一覧の箱へ渡さない */
const noMenu = (e: MouseEvent) => e.stopPropagation();

/** 行の名前の代わりに置く入力欄（ノートの一覧の行と同じ形。終えたあとのピントは useCandidateReveal が決める） */
function NameField({ s, edit }: { s: TaskListState; edit: CandidateEdit }) {
  return (
    <InlineName
      key={`${edit.id}:${edit.round}`}
      initial={edit.initial ?? candidateRowName(edit.kind, edit.path)}
      maxLength={TASK_NAME_MAX}
      buttons={false}
      restoreFocus={false}
      onSubmit={(name, end) => s.edit.submit(edit, name, end)}
      onCancel={(end, typed) => s.edit.cancel(edit, end, typed)}
    />
  );
}

/**
 * タスク候補の行（左端にファイルのアイコン・名前。AI が入れた候補は AI のバッジ・押されていない確かめのベル、完了・取消はバッジ。乗せると記録（誰が・いつ入れた・変えた）と取消の理由）。候補には 1 件の画面がないので、
 * AI の確かめが待っていれば行の下にそのカードを出して、ここで押せるようにする
 */
function CandidateRow({ s, item, proposals }: { s: TaskListState; item: CandidateItem; proposals: readonly TaskProposal[] | undefined }) {
  const edit = editOf(s, "candidate", item.path);
  const lead = (
    <span className="task-row-lead muted">
      <FileText size={13} aria-hidden />
    </span>
  );
  // 押せる行（button）の中に入力欄は置けないので、書いている間は別の要素にする
  const line = edit ? (
    <div className="list-item task-row" data-candidate-path={item.path} onContextMenu={noMenu}>
      {lead}
      <NameField s={s} edit={edit} />
    </div>
  ) : (
    <button
      type="button"
      className="list-item task-row"
      data-candidate-path={item.path}
      data-tip={candidateRowTip(item, formatDayTime)}
      onClick={() => s.openCandidate(item)}
      onContextMenu={(e) => s.menu.open(e, { kind: "candidate", item })}
    >
      {lead}
      <span className="task-row-main">
        <span className="task-row-name">{item.name}</span>
      </span>
      {item.added_by === "ai" && <Tag className="task-row-ai">{ACTOR_LABELS.ai}</Tag>}
      <PendingMark count={item.pending_proposals} />
      {item.state !== "open" && <TaskStateBadge state={item.state === "done" ? "done" : "cancelled"} label={CANDIDATE_STATE_LABELS[item.state]} />}
    </button>
  );
  return (
    <>
      {line}
      {proposals && (
        <div className="task-candidate-proposals" onContextMenu={noMenu}>
          {proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} showTarget={false} />
          ))}
        </div>
      )}
    </>
  );
}

/** フォルダの行と中身（畳める。右端に中に作るボタンと、右クリック。空でも出す）。中のフォルダも同じ形で入れ子にする */
function FolderSection({ s, folder, row }: { s: TaskListState; folder: CandidateFolderView; row: (item: CandidateItem) => ReactNode }) {
  const { heading } = folder;
  const key = foldKey.heading(s.projectId, heading);
  const edit = editOf(s, "folder", heading);
  const openMenu = (e: MouseEvent) => s.menu.open(e, { kind: "folder", heading });
  return (
    <FoldSection
      look={FOLD_GROUP}
      icon={Folder}
      label={folder.name}
      count={folder.count}
      open={s.isOpen(key)}
      onToggle={() => s.toggle(key)}
      name={edit ? <NameField s={s} edit={edit} /> : undefined}
      actions={edit ? undefined : <AddCandidateButton s={s} heading={heading} />}
      data-candidate-path={heading}
      onContextMenu={edit ? noMenu : openMenu}
    >
      {folder.folders.map((f) => (
        <FolderSection key={f.heading} s={s} folder={f} row={row} />
      ))}
      {folder.items.map(row)}
      {folder.folders.length === 0 && folder.items.length === 0 && (
        <p className="task-list-note muted small" onContextMenu={openMenu}>
          候補はありません
        </p>
      )}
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
