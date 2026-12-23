import { checkedFixIdsOf } from "@shared/tasks/findings";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";
import { TaskReviewFixButton } from "@/features/tasks/ui/detail/TaskReviewFixButton";
import { TaskStartButton } from "@/features/tasks/ui/detail/TaskStartButton";
import { LockChatButton } from "@/features/tasks/ui/parts/LockChatButton";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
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
        <button type="button" className={className} data-size="sm" onClick={() => void moveTaskState(projectId, shown, item.action, "notice")}>
          {item.action.label}
        </button>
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
