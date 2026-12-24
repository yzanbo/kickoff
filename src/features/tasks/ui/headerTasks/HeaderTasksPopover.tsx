import "./HeaderTasksPopover.css";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useRef, type KeyboardEvent, type RefObject } from "react";
import { formatTaskNumber, TASK_PHASE_LABELS } from "@shared/chat/chatTask";
import type { AgentState } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { menuKeys } from "@/foundation/ui/kit/keys";
import { useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { Popover } from "@/foundation/ui/kit/Popover";
import { TaskStateBadge, TaskWaitMark } from "@/features/chat/ui";
import { ChatStatesMark } from "@/features/tasks/ui/parts/ChatStatesMark";
import { phaseNavKey, taskNavKey, type HeaderTaskGroup } from "./headerTasksModel";
import { useHeaderTasks } from "./useHeaderTasks";
import { navItems, useHeaderTasksFocus } from "./useHeaderTasksFocus";

/** タスクの行（つながるチャットの状態の点・番号・名前・完了待ちの印・状態のバッジ） */
function TaskRow({ task, states, onOpen }: { task: TaskSummary; states: readonly AgentState[] | undefined; onOpen: () => void }) {
  return (
    <button type="button" className="list-item header-tasks-row" data-nav-key={taskNavKey(task.number)} onClick={onOpen}>
      <ChatStatesMark states={states} />
      <span className="header-tasks-number muted">{formatTaskNumber(task.number)}</span>
      <span className="header-tasks-name">{task.name}</span>
      <TaskWaitMark task={task} look="text" className="header-tasks-waits" />
      <TaskStateBadge state={task.state} />
    </button>
  );
}

/**
 * 大グループの見出し（名前と件数）。畳めるもの（完了・取消）は、見出しの全体が開閉の 1 つのボタン
 * （FoldHead は矢印と名前でボタンが 2 つになり、↑↓ で 1 つの見出しに 2 回止まるので使わない）
 */
function GroupHead({ group, onToggle }: { group: HeaderTaskGroup; onToggle: () => void }) {
  const text = (
    <>
      <span>{TASK_PHASE_LABELS[group.phase]}</span>
      <span className="header-tasks-count">{group.count}</span>
    </>
  );
  if (!group.foldable) return <div className="header-tasks-head">{text}</div>;
  const Arrow = group.open ? ChevronDown : ChevronRight;
  return (
    <button type="button" className="list-item header-tasks-head" data-nav-key={phaseNavKey(group.phase)} aria-expanded={group.open} onClick={onToggle}>
      <Arrow size={12} aria-hidden />
      {text}
    </button>
  );
}

/**
 * 見出しのボタンの下に開くタスクの一覧。大グループごとに、ツールパネルの一覧と同じ並びで出し、行を押すとそのタスクとチャットを開く。
 * 見出しの中に描くと見出しのボタンの大きさの規則が当たるので、body の直下に出す（portal）
 */
export function HeaderTasksPopover({
  projectId,
  anchor,
  onDismiss,
  onClose,
}: {
  projectId: number;
  /** 開いたボタン */
  anchor: RefObject<HTMLElement | null>;
  /** 閉じるキー・×・外側のクリックで閉じる（中のピントは開いたボタンへ戻す） */
  onDismiss: () => void;
  /** 行を押して閉じる（ピントは開いた画面に任せる） */
  onClose: () => void;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const { view, chatStates, togglePhase, retry, openRow } = useHeaderTasks(projectId, onClose);
  const { body, notice, navKeys } = view;
  const { rememberFocus } = useHeaderTasksFocus({ bodyRef, anchor, navKeys });
  const nav = useRovingList({ mode: "focus", moveKeys: menuKeys, items: navItems });
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // 見出しのボタンを Enter で押したまま開くと、ピントの移った先頭の行まで続けて押される（Space は離したときに押すので起きない）
    if (e.repeat && e.key === "Enter") e.preventDefault();
    else nav.onKeyDown(e);
  };
  return (
    // tabIndex: 題名や縁を押しても、ピントを一覧の中に残す（外れると ↑↓ が届かず、閉じてもボタンへ戻らない）
    <Popover anchor={anchor} title="タスク" label="タスク" portal tabIndex={-1} className="header-tasks-popover" onClose={onDismiss} onKeyDown={onKeyDown}>
      <div ref={bodyRef} tabIndex={-1} className="header-tasks-body" onFocus={rememberFocus}>
        {notice && <ErrorText message={notice.message} className="header-tasks-note" onRetry={retry} />}
        {(body.kind === "loading" || notice?.retrying) && <p className="header-tasks-note muted small">読み込み中…</p>}
        {body.kind === "empty" && <p className="header-tasks-note muted small">タスクはありません</p>}
        {body.kind === "list" &&
          body.groups.map((group) => (
            <div key={group.phase} role="group" aria-label={TASK_PHASE_LABELS[group.phase]} className="header-tasks-group">
              <GroupHead group={group} onToggle={() => togglePhase(group.phase)} />
              {group.tasks.map((task) => (
                <TaskRow key={task.number} task={task} states={chatStates.get(task.number)} onOpen={() => openRow(task)} />
              ))}
            </div>
          ))}
      </div>
    </Popover>
  );
}
