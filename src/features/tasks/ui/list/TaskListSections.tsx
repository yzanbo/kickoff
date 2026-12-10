import type { DragEvent } from "react";
import { Folder, FolderX, Mailbox } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { AgentState } from "@shared/chat/types";
import { stepProgress } from "@shared/tasks/flow";
import { ACTOR_LABELS, INBOX_STATE_LABELS, type InboxItem, type TaskProposal, type TaskSummary } from "@shared/tasks/types";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime } from "@/foundation/ui/lib/time";
import { StatusSlot, summaryState, TaskStateBadge } from "@/features/chat/ui";
import type { InboxView, StateGroupView } from "@/features/tasks/ui/boardModel";
import { chatStatesTip } from "@/features/tasks/ui/chatDotModel";
import { ProposalCard } from "@/features/tasks/ui/proposal/ProposalCard";
import { inboxHasPending, proposalsByInbox } from "@/features/tasks/ui/proposal/proposalModel";
import { usePendingProposals } from "@/features/tasks/ui/stores";
import { TASK_DRAG } from "@/features/tasks/ui/taskDrag";
import { firstLine } from "@/features/tasks/ui/taskStateModel";
import { inboxRowTip } from "./inboxRowModel";
import { foldKey, type TaskListState } from "./useTaskList";

/** 確かめ待ちの印（AI が出した確かめがまだ押されていない） */
function PendingMark({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="task-row-mark" data-tip={`確かめ待ち（AI の確かめが ${count} 件あります）`}>
      <StatusDot state="needs-input" />
    </span>
  );
}

/**
 * つながるチャットの状態の点（いちばん強い状態。作業中でほかに未読があれば緑の点を重ねる）。乗せると状態ごとの数。
 * 乗せた文は StatusSlot の title（data-tip と重ねない）。チャットがなければ出さない
 */
function ChatStatesMark({ states }: { states: readonly AgentState[] | undefined }) {
  if (!states?.length) return null;
  return (
    <span className="task-row-mark">
      <StatusSlot {...summaryState(states)} label={chatStatesTip(states)} />
    </span>
  );
}

/** タスクの行（番号・名前・ステップの進み・チャットの状態の点・確かめ待ちの印。取消は名前の下に理由の 1 行目）。運んでほかのタスクの参考資料の欄へ落とせる */
function TaskRow({ s, task }: { s: TaskListState; task: TaskSummary }) {
  const progress = stepProgress(task.steps_checked, task.steps_total);
  const reason = task.state === "cancelled" ? firstLine(task.cancel_reason) : null;
  const startDrag = (e: DragEvent) => {
    TASK_DRAG.start(e, { projectId: s.projectId, number: task.number });
    startDragGhost(e);
  };
  return (
    <button
      type="button"
      className="list-item task-row"
      draggable
      onDragStart={startDrag}
      onClick={() => s.openTask(task.number)}
      onContextMenu={(e) => s.menu.open(e, { kind: "task", task })}
    >
      <span className="task-row-number muted">{formatTaskNumber(task.number)}</span>
      <span className="task-row-main">
        <span className="task-row-name">{task.name}</span>
        {reason && <span className="task-row-reason muted">{reason}</span>}
      </span>
      {task.folder_missing && (
        <span className="task-row-mark muted" data-tip="フォルダが見つかりません（名前を変えた・動かした・ゴミ箱に入れたあと、見つけ直せませんでした）">
          <FolderX size={13} aria-label="フォルダが見つかりません" />
        </span>
      )}
      {progress && (
        <span className="task-row-progress muted" data-tip={`ステップ ${progress}（チェック済み / 全部）`}>
          {progress}
        </span>
      )}
      <ChatStatesMark states={s.chatStates.get(task.number)} />
      <PendingMark count={task.pending_proposals} />
    </button>
  );
}

/**
 * 受け箱の候補の行（名前。AI が入れた候補は AI のバッジ、済・取消はバッジ。乗せると記録（誰が・いつ入れた・変えた）と取消の理由）。候補には 1 件の画面がないので、
 * AI の確かめが待っていれば行の下にそのカードを出して、ここで押せるようにする
 */
function InboxRow({ s, item, proposals }: { s: TaskListState; item: InboxItem; proposals: readonly TaskProposal[] | undefined }) {
  return (
    <>
      <button
        type="button"
        className="list-item task-row"
        data-tip={inboxRowTip(item, formatDayTime)}
        onClick={() => s.openInbox(item)}
        onContextMenu={(e) => s.menu.open(e, { kind: "inbox", item })}
      >
        <span className="task-row-main">
          <span className="task-row-name">{item.name}</span>
        </span>
        {item.added_by === "ai" && <Tag className="task-row-ai">{ACTOR_LABELS.ai}</Tag>}
        <PendingMark count={item.pending_proposals} />
        {item.state !== "open" && <TaskStateBadge state={item.state === "done" ? "done" : "cancelled"} label={INBOX_STATE_LABELS[item.state]} />}
      </button>
      {proposals && (
        <div className="task-inbox-proposals">
          {proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} showTarget={false} />
          ))}
        </div>
      )}
    </>
  );
}

/** 受け箱（直下の候補 → 見出しごと（畳める）→ 済んだ候補・やめた候補（はじめ畳む））。確かめ待ちの候補があるときだけ、まだ押されていない確かめを読む */
export function InboxSection({ s, inbox }: { s: TaskListState; inbox: InboxView }) {
  const { projectId } = s;
  const count = inbox.loose.length + inbox.headings.reduce((n, h) => n + h.items.length, 0);
  const all = [...inbox.loose, ...inbox.headings.flatMap((h) => h.items), ...inbox.closed];
  const pending = proposalsByInbox(usePendingProposals(projectId, inboxHasPending(all)).data ?? []);
  const row = (item: InboxItem) => <InboxRow key={item.path} s={s} item={item} proposals={pending.get(item.path)} />;
  const inboxKey = foldKey.inbox(projectId);
  const closedKey = foldKey.closed(projectId);
  return (
    <FoldSection look={FOLD_ROW} icon={Mailbox} label="受け箱" count={count} open={s.isOpen(inboxKey)} onToggle={() => s.toggle(inboxKey)}>
      {inbox.loose.map(row)}
      {inbox.headings.map(({ heading, items }) => {
        const key = foldKey.heading(projectId, heading);
        return (
          <FoldSection key={heading} look={FOLD_ROW} icon={Folder} label={heading} count={items.length} open={s.isOpen(key)} onToggle={() => s.toggle(key)}>
            {items.length === 0 ? <p className="task-list-note muted small">候補はありません</p> : items.map(row)}
          </FoldSection>
        );
      })}
      {inbox.closed.length > 0 && (
        <FoldSection look={FOLD_ROW} label="済んだ候補・やめた候補" count={inbox.closed.length} open={s.isOpen(closedKey, false)} onToggle={() => s.toggle(closedKey, false)}>
          {inbox.closed.map(row)}
        </FoldSection>
      )}
    </FoldSection>
  );
}

/** 状態のまとまり（実行中 → 実行待ち → 検討中 → 済 → 取消。済・取消ははじめ畳む） */
export function StateSection({ s, group }: { s: TaskListState; group: StateGroupView }) {
  const key = foldKey.state(s.projectId, group.state);
  const defaultOpen = s.stateOpenByDefault(group.state);
  return (
    <FoldSection
      look={FOLD_ROW}
      label={<TaskStateBadge state={group.state} />}
      count={group.tasks.length}
      open={s.isOpen(key, defaultOpen)}
      onToggle={() => s.toggle(key, defaultOpen)}
    >
      {group.tasks.map((task) => (
        <TaskRow key={task.number} s={s} task={task} />
      ))}
    </FoldSection>
  );
}
