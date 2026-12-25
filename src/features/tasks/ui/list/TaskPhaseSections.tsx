import { FolderX, Hourglass } from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatTaskNumber, hasStateHeads, TASK_PHASE_LABELS } from "@shared/chat/chatTask";
import { stepProgress } from "@shared/tasks/flow";
import type { TaskSummary } from "@shared/tasks/types";
import { FOLD_ROW, FoldSection, type FoldHeadProps } from "@/foundation/ui/kit/FoldHead";
import { ROW_PROGRESS_HOST, RowProgress } from "@/foundation/ui/kit/RowProgress";
import { cx } from "@/foundation/ui/lib/cx";
import { TaskStateBadge } from "@/features/chat/ui";
import { phaseOpenByDefault, phaseTaskCount, type PhaseGroupView, type StateGroupView } from "@/features/tasks/ui/boardModel";
import { ChatStatesMark } from "@/features/tasks/ui/parts/ChatStatesMark";
import { NoFindingsBadge } from "@/features/tasks/ui/parts/NoFindingsBadge";
import { startTaskDrag } from "@/features/tasks/ui/taskDrag";
import { firstLine } from "@/features/tasks/ui/taskStateModel";
import { foldKey } from "./foldModel";
import { PHASE_ICONS } from "./phaseIcons";
import { phaseGroupsFor } from "./stateDropModel";
import { FOLD_GROUP, PendingMark } from "./TaskListSections";
import { progressTipOf, rowFillOf, rowWaitsOf } from "./taskRowModel";
import { useStateDrop, type StateDrops } from "./useStateDrop";
import type { TaskListState } from "./useTaskList";

/**
 * タスクの行（左端にチャットの状態の点・番号・名前（後ろにフォルダが見つからない印。下に、取消は理由の 1 行目、ほかは完了待ちか「✓ 待ちが終わりました」）・「指摘なし」のバッジ・押されていない確かめのベル・進み。
 * 進みの数と背景の青は状態で決まるもの（progressKindOf・progressRatioOf）を数え、乗せた文で何を数えているかを言う）。いま見えているチャットのタスクは灰色の地（サイドバーで灰色になる行と同じ）。
 * 運んでほかのタスクの参考資料の欄・状態の小見出しへ落とせる
 */
function TaskRow({ s, task }: { s: TaskListState; task: TaskSummary }) {
  const progress = stepProgress(task.steps_checked, task.steps_total);
  const reason = task.state === "cancelled" ? firstLine(task.cancel_reason) : null;
  const waits = rowWaitsOf(task);
  const fill = rowFillOf(task);
  return (
    <button
      type="button"
      className={cx("list-item task-row", fill && ROW_PROGRESS_HOST, s.highlighted.has(task.number) && "selected")}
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
        {waits && (
          <span className="task-row-reason task-row-waits muted" data-tip={waits.tip}>
            {!waits.ended && <Hourglass size={11} aria-hidden />}
            {waits.text}
          </span>
        )}
      </span>
      <NoFindingsBadge task={task} />
      <PendingMark count={task.pending_proposals} />
      {progress && (
        <span className="task-row-progress muted" data-tip={progressTipOf(task) ?? undefined}>
          {progress}
        </span>
      )}
      {fill && <RowProgress {...fill} />}
    </button>
  );
}

/** 見出しの名前と、運んでいる間だけ添える落とせない理由 */
function DropLabel({ label, reason }: { label: ReactNode; reason: string | null }) {
  return (
    <>
      {label}
      {reason && <span className="task-state-drop-reason">{reason}</span>}
    </>
  );
}

/**
 * タスクのない状態・完了確認・完了・取消のまとまり（はじめ畳む）。開閉は覚えず、この部品の中だけで持つ（前に開いた状態が空になっても畳んで出し、
 * タスクが入ると部品ごと替わって、前に覚えた開閉へ戻る）
 */
function EmptySection(head: Omit<FoldHeadProps, "open" | "onToggle" | "count"> & { wrapClassName?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <FoldSection {...head} count={0} open={open} onToggle={() => setOpen(!open)}>
      <p className="task-list-note muted small">タスクはありません</p>
    </FoldSection>
  );
}

/** 空の見出しを薄くするクラス（運んでいる間は、落とせない見出しの薄さと見分けられるように薄くしない） */
const emptyClass = (empty: boolean, drop: StateDrops) => empty && !drop.dragging && "tasks-group-empty";

/**
 * 状態のまとまり（小見出しを出す大グループの中。流れの順・はじめ開く。空なら EmptySection）。タスクの行を落とすとその状態へ移す（見出しと中の行のどこへでも。
 * 畳んだままでも落とせる）。落とせない理由（ロック中・レビュー中。stateDropOf）は、運んでいる間だけ見出しにも添える
 */
function StateSection({ s, group, drop }: { s: TaskListState; group: StateGroupView; drop: StateDrops }) {
  const key = foldKey.state(s.projectId, group.state);
  const target = drop.targetOf(group.state);
  const empty = group.tasks.length === 0;
  const head = { look: FOLD_ROW, wrapClassName: cx(emptyClass(empty, drop)), label: <DropLabel label={<TaskStateBadge state={group.state} />} reason={target.reason} /> };
  return (
    <div {...target.props}>
      {empty ? (
        <EmptySection {...head} />
      ) : (
        <FoldSection {...head} count={group.tasks.length} open={s.isOpen(key)} onToggle={() => s.toggle(key)}>
          {group.tasks.map((task) => (
            <TaskRow key={task.number} s={s} task={task} />
          ))}
        </FoldSection>
      )}
    </div>
  );
}

/**
 * 大グループのまとまり（アイコン・件数・畳める。完了・取消は見出しを薄くし、はじめ畳む）。中に状態の小見出しを並べる。状態が 1 つの完了確認・完了・取消は小見出しを出さずに
 * 行を直に並べ（空なら EmptySection）、見出しと中の行のどこへ落としてもその状態へ移す。小見出しを出す大グループは、空でも同じ覚えで開閉し（タスクが入っても畳んだまま）、
 * 運んでいる間は開いて見せる（落とす先の小見出しを隠さない。覚えは変えない）
 */
function PhaseSection({ s, phase, drop }: { s: TaskListState; phase: PhaseGroupView; drop: StateDrops }) {
  const key = foldKey.phase(s.projectId, phase.phase);
  const defaultOpen = phaseOpenByDefault(phase.phase);
  const heads = hasStateHeads(phase.phase);
  const [only] = phase.states;
  const target = !heads && only ? drop.targetOf(only.state) : null;
  const count = phaseTaskCount(phase);
  const empty = count === 0;
  const head = {
    look: FOLD_GROUP,
    wrapClassName: cx(!defaultOpen && "tasks-group-closed", emptyClass(empty, drop)),
    icon: PHASE_ICONS[phase.phase],
    label: <DropLabel label={TASK_PHASE_LABELS[phase.phase]} reason={target?.reason ?? null} />,
  };
  const section =
    empty && !heads ? (
      <EmptySection {...head} />
    ) : (
      <FoldSection {...head} count={count} open={(heads && drop.dragging) || s.isOpen(key, defaultOpen)} onToggle={() => s.toggle(key, defaultOpen)}>
        {heads
          ? phase.states.map((group) => <StateSection key={group.state} s={s} group={group} drop={drop} />)
          : phase.states.flatMap((group) => group.tasks).map((task) => <TaskRow key={task.number} s={s} task={task} />)}
      </FoldSection>
    );
  return target ? <div {...target.props}>{section}</div> : section;
}

/** タスクの一覧（大グループの見出しを流れの順に、その下に状態の小見出し。空のものも出す。検索の間は当たりのあるものだけだが、行を運んでいる間は落とす先にするため全部出す） */
export function PhaseList({ s, phases }: { s: TaskListState; phases: readonly PhaseGroupView[] }) {
  const drop = useStateDrop(s);
  return phaseGroupsFor(phases, !s.searching || drop.dragging).map((phase) => <PhaseSection key={phase.phase} s={s} phase={phase} drop={drop} />);
}
