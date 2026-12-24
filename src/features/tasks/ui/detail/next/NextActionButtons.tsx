import { useState } from "react";
import { checkedFixIdsOf } from "@shared/tasks/findings";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";
import { TaskReviewFixButton } from "@/features/tasks/ui/detail/TaskReviewFixButton";
import { TaskStartButton } from "@/features/tasks/ui/detail/TaskStartButton";
import { LockChatButton } from "@/features/tasks/ui/parts/LockChatButton";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
import type { StateAction } from "@/features/tasks/ui/taskStateModel";
import type { FrameHold } from "./frameHold";
import { compactButtonAt, type NextButton } from "./nextActionModel";

/** 縮めた枠にも残すボタンの印（CSS がこれ以外を隠す） */
const KEEP = "task-next-keep";

interface ButtonsProps {
  projectId: number;
  detail: TaskDetail;
  /** 描いている材料のタスク（枠を止めている間は、開いたときのもの） */
  shown: TaskSummary;
  hold: FrameHold;
}

/** 状態を移すボタン（応答を待つ間に続けて押しても、2 回は移さない） */
function MoveButton({ projectId, task, action, className }: { projectId: number; task: TaskSummary; action: StateAction; className: string }) {
  const [moving, setMoving] = useState(false);
  const move = () => {
    if (moving) return;
    setMoving(true);
    void moveTaskState(projectId, task, action, "notice").finally(() => setMoving(false));
  };
  return (
    <button type="button" className={className} data-size="sm" aria-busy={moving || undefined} onClick={move}>
      {action.label}
    </button>
  );
}

/** 枠のボタン 1 つ（種類ごとに、いまある部品を出す） */
function ButtonOf({ projectId, detail, shown, hold, item, keep }: ButtonsProps & { item: NextButton; keep: boolean }) {
  const className = cx("btn", item.primary && "btn-primary", keep && KEEP);
  switch (item.kind) {
    case "start":
      return <TaskStartButton projectId={projectId} detail={detail} button={item.button} state={shown.state} className={className} hold={hold} />;
    case "fix":
      return (
        <TaskReviewFixButton
          projectId={projectId}
          detail={detail}
          button={item.button}
          state={shown.state}
          selectedIds={checkedFixIdsOf(shown.state, detail.findings)}
          className={className}
          hold={hold}
        />
      );
    case "move":
      return (
        <MoveButton projectId={projectId} task={shown} action={item.action} className={className} />
      );
    case "open_chat":
      return <LockChatButton projectId={projectId} task={shown} open={{ chatId: item.chatId, label: "チャットを開く" }} className={className} />;
  }
}

const keyOf = (item: NextButton): string => (item.kind === "start" || item.kind === "fix" ? `${item.kind}:${item.button.kind}` : item.kind);

/** 枠のボタンの並び（塗りつぶしは右端に 1 つ。縮めたときは 1 つだけ残す） */
export function NextActionButtons({ buttons, ...props }: ButtonsProps & { buttons: readonly NextButton[] }) {
  const keepAt = compactButtonAt(buttons);
  return (
    <div className="task-next-buttons">
      {buttons.map((item, i) => (
        <ButtonOf key={keyOf(item)} {...props} item={item} keep={i === keepAt} />
      ))}
    </div>
  );
}
