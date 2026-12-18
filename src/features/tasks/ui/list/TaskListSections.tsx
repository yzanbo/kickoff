import { BellDot, ClipboardList, FileText, Folder, FolderX, Lightbulb, Plus } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { AgentState } from "@shared/chat/types";
import { stepProgress } from "@shared/tasks/flow";
import { ACTOR_LABELS, CANDIDATE_STATE_LABELS, type CandidateItem, type TaskProposal, type TaskSummary } from "@shared/tasks/types";
import { FOLD_ROW, FoldSection, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Tag } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { StatusSlot, summaryState, TaskStateBadge } from "@/features/chat/ui";
import type { CandidateView, StateGroupView } from "@/features/tasks/ui/boardModel";
import { chatStatesTip } from "@/features/tasks/ui/chatDotModel";
import { NoFindingsBadge } from "@/features/tasks/ui/parts/NoFindingsBadge";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { candidateHasPending, proposalsByCandidate } from "@/features/tasks/ui/proposal/proposalModel";
import { usePendingProposals } from "@/features/tasks/ui/stores";
import { startTaskDrag } from "@/features/tasks/ui/taskDrag";
import { firstLine } from "@/features/tasks/ui/taskStateModel";
import { candidateRowTip } from "./candidateRowModel";
import { stateGroupsFor } from "./stateDropModel";
import { useStateDrop, type StateDropTarget } from "./useStateDrop";
import { foldKey } from "./foldModel";
import type { TaskListState } from "./useTaskList";

/** 「タスク候補」「タスク」の大見出し（中の状態・フォルダの小見出し FOLD_ROW より強く。文字の色と太さはグループの見出しの型） */
const FOLD_BIG: FoldLook = { wrap: "row-section", head: "custom-group-head tasks-big-head", name: "custom-group-name", count: "custom-group-count", iconSize: 13 };

/** 押されていない確かめの印（AI が出した確かめがまだ押されていない。右に置き、左端のチャットの「回答待ち」の点と同じ色でも形を分けるため点付きのベル） */
function PendingMark({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="task-row-mark task-row-pending" data-state="needs-input" data-tip={`AI の確かめが ${count} 件あります（押すまで待っています）`}>
      <BellDot size={13} aria-label={`AI の確かめが ${count} 件あります`} />
    </span>
  );
}

/**
 * 行の左端の、つながるチャットの状態の点（サイドバーのチャットの行と同じ StatusSlot。いちばん強い状態で、作業中でほかに未読があれば緑の点を重ねる）。乗せると状態ごとの数。
 * 乗せた文は StatusSlot の title（data-tip と重ねない）。チャットがなくても同じ幅を空ける
 */
function ChatStatesMark({ states }: { states: readonly AgentState[] | undefined }) {
  return <span className="task-row-lead">{states?.length ? <StatusSlot {...summaryState(states)} label={chatStatesTip(states)} /> : null}</span>;
}

/**
 * タスクの行（左端にチャットの状態の点・番号・名前（後ろにフォルダが見つからない印。取消は下に理由の 1 行目）・「直し」と「指摘なし」のバッジ・ステップの進み・押されていない確かめのベル。
 * 実装中・実装後レビュー中・実装後レビュー修正中は下の端に進みのバー）。いま見えているチャットのタスクは灰色の地（サイドバーで灰色になる行と同じ）。
 * 運んでほかのタスクの参考資料の欄・状態の小見出しへ落とせる
 */
function TaskRow({ s, task }: { s: TaskListState; task: TaskSummary }) {
  const progress = stepProgress(task.steps_checked, task.steps_total);
  const reason = task.state === "cancelled" ? firstLine(task.cancel_reason) : null;
  return (
    <button
      type="button"
      className={cx("list-item task-row", s.highlighted.has(task.number) && "selected")}
      data-task-number={task.number}
      draggable
      onDragStart={(e) => startTaskDrag(e, { projectId: s.projectId, number: task.number })}
      onClick={() => s.openTask(task.number)}
      onContextMenu={(e) => s.menu.open(e, { kind: "task", task })}
    >
      <ChatStatesMark states={s.chatStates.get(task.number)} />
      <span className="task-row-number muted">{formatTaskNumber(task.number)}</span>
      <span className="task-row-main">
        <span className="task-row-title">
          <span className="task-row-name">{task.name}</span>
          {task.folder_missing && (
            <span className="task-row-mark muted" data-tip="フォルダが見つかりません（名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした）">
              <FolderX size={13} aria-label="フォルダが見つかりません" />
            </span>
          )}
        </span>
        {reason && <span className="task-row-reason muted">{reason}</span>}
      </span>
      <NoFindingsBadge task={task} />
      {progress && (
        <span
          className="task-row-progress muted"
          data-tip={
            task.state === "spec_review_fixing"
              ? `修正対象の指摘 ${progress}（対応済み / 選択）`
              : task.state === "impl_review_fixing"
                ? `直しのステップ ${progress}（チェック済み / 全部）`
                : task.state === "impl_reviewing"
                  ? `レビューの観点 ${progress}（確認済み / 全部）`
                  : `実装ステップ ${progress}（チェック済み / 全部）`
          }
        >
          {progress}
        </span>
      )}
      <PendingMark count={task.pending_proposals} />
      <StepProgressBar task={task} className="task-row-bar" />
    </button>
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

/** 見出しの行の右端の「＋」（heading のフォルダに入れる。null はタスク候補の直下） */
function AddCandidateButton({ s, heading }: { s: TaskListState; heading: string | null }) {
  const label = heading === null ? "タスク候補を入れる" : `「${heading}」にタスク候補を入れる`;
  return <IconButton icon={Plus} size="sm" iconSize={13} label={label} title={`${label}（思いついたことを、まずここに書いておけます）`} onClick={() => void s.add(heading)} />;
}

/**
 * 「タスク候補」の大見出し（直下の候補 → フォルダごと（畳める）→ 済んだ候補・やめた候補（はじめ畳む））。大見出しとフォルダの行は右端に「＋」と右クリック（空でも出す）。押されていない確かめのある候補があるときだけ、まだ押されていない確かめを読む */
export function CandidateSection({ s, candidates }: { s: TaskListState; candidates: CandidateView }) {
  const { projectId } = s;
  const count = candidates.loose.length + candidates.headings.reduce((n, h) => n + h.items.length, 0);
  const all = [...candidates.loose, ...candidates.headings.flatMap((h) => h.items), ...candidates.closed];
  const pending = proposalsByCandidate(usePendingProposals(projectId, candidateHasPending(all)).data ?? []);
  const row = (item: CandidateItem) => <CandidateRow key={item.path} s={s} item={item} proposals={pending.get(item.path)} />;
  const candidateKey = foldKey.candidates(projectId);
  const closedKey = foldKey.closed(projectId);
  return (
    <FoldSection
      look={FOLD_BIG}
      icon={Lightbulb}
      label="タスク候補"
      count={count}
      open={s.isOpen(candidateKey)}
      onToggle={() => s.toggle(candidateKey)}
      actions={<AddCandidateButton s={s} heading={null} />}
      onContextMenu={(e) => s.menu.open(e, { kind: "candidates" })}
    >
      {candidates.loose.map(row)}
      {candidates.headings.map(({ heading, items }) => {
        const key = foldKey.heading(projectId, heading);
        return (
          <FoldSection
            key={heading}
            look={FOLD_ROW}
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
        <FoldSection look={FOLD_ROW} label="済んだ候補・やめた候補" count={candidates.closed.length} open={s.isOpen(closedKey, false)} onToggle={() => s.toggle(closedKey, false)}>
          {candidates.closed.map(row)}
        </FoldSection>
      )}
    </FoldSection>
  );
}

/**
 * 状態のまとまり（流れの順。完了・取消ははじめ畳む）。タスクの行を落とすとその状態へ移す（見出しと中の行のどこへでも。畳んだままでも落とせる）。
 * 落とせない理由（ロック中・レビュー中。stateDropOf）は、運んでいる間だけ見出しにも添える
 */
function StateSection({ s, group, drop }: { s: TaskListState; group: StateGroupView; drop: StateDropTarget }) {
  const key = foldKey.state(s.projectId, group.state);
  const defaultOpen = s.stateOpenByDefault(group.state);
  return (
    <div {...drop.props}>
      <FoldSection
        look={FOLD_ROW}
        label={
          <>
            <TaskStateBadge state={group.state} />
            {drop.reason && <span className="task-state-drop-reason">{drop.reason}</span>}
          </>
        }
        count={group.tasks.length}
        open={s.isOpen(key, defaultOpen)}
        onToggle={() => s.toggle(key, defaultOpen)}
      >
        {group.tasks.map((task) => (
          <TaskRow key={task.number} s={s} task={task} />
        ))}
      </FoldSection>
    </div>
  );
}

/** 「タスク」の大見出し（下に状態の小見出しを流れの順に。タスクの行を運んでいる間は、落とす先にするため空の状態の見出しも出す） */
export function TaskSection({ s, groups }: { s: TaskListState; groups: readonly StateGroupView[] }) {
  const key = foldKey.tasks(s.projectId);
  const drop = useStateDrop(s);
  return (
    <FoldSection look={FOLD_BIG} icon={ClipboardList} label="タスク" count={groups.reduce((n, g) => n + g.tasks.length, 0)} open={s.isOpen(key)} onToggle={() => s.toggle(key)}>
      {stateGroupsFor(groups, drop.dragging).map((group) => (
        <StateSection key={group.state} s={s} group={group} drop={drop.targetOf(group.state)} />
      ))}
    </FoldSection>
  );
}
