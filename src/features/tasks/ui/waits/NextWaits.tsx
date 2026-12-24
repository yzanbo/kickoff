import "./NextWaits.css";
import { useState } from "react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { waitsHeading, type TaskWait } from "@shared/tasks/waits";
import { TaskStateBadge } from "@/features/chat/ui";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { openTaskWaits } from "./TaskWaitsDialog";
import { removeTaskWaits } from "./waitActions";

/** 待ちの相手 1 件（完了した相手は ✓ を付けて残す。取消・見つからない相手には、待つのをやめるか選び直すボタンを出す） */
function WaitRow({ nav, task, wait }: { nav: TaskNav; task: TaskSummary; wait: TaskWait }) {
  const [removing, setRemoving] = useState(false);
  const number = formatTaskNumber(wait.number);
  const gone = wait.state === null || wait.state === "cancelled";
  const remove = () => {
    setRemoving(true);
    void removeTaskWaits(nav.projectId, task.number, [wait.id]).finally(() => setRemoving(false));
  };
  return (
    <li className="task-next-wait">
      <span className="task-next-wait-head">
        {wait.state === "done" && <span aria-hidden>✓</span>}
        {/* 番号は同じ欄の 1 件の画面にする（open を使うと、画面だけの別ウィンドウから押したときに、メインのウィンドウに開くため） */}
        {wait.name === null ? (
          <span className="muted">{number}</span>
        ) : (
          <button type="button" className="link-button" data-tip={`${number} を開く`} onClick={() => nav.openTask(wait.number)}>
            {number}
          </button>
        )}
        <span className="task-next-wait-name">{wait.name ?? "見つかりません"}</span>
        {wait.state !== null && <TaskStateBadge state={wait.state} />}
        {gone ? (
          <span className="task-next-wait-actions">
            <button type="button" className="btn" data-size="sm" aria-label={`待つのをやめる（${number}）`} disabled={removing} onClick={remove}>
              待つのをやめる
            </button>
            <button type="button" className="btn" data-size="sm" aria-label={`相手を選び直す（${number}）`} disabled={removing} onClick={() => openTaskWaits(nav.projectId, task, [wait.id])}>
              相手を選び直す
            </button>
          </span>
        ) : (
          <button type="button" className="link-button task-next-wait-remove" aria-label={`${number} の完了待ちを外す`} disabled={removing} onClick={remove}>
            外す
          </button>
        )}
      </span>
      {wait.reason !== null && <span className="task-next-wait-reason muted">{wait.reason}</span>}
    </li>
  );
}

/**
 * 「次にやること」の枠の中の、待っている相手の並び（待ちがなければ出さない）。枠の文とボタンは止めている間もいまの待ちを出すので、task は生きている値を渡す。
 * 縮めた枠では CSS で隠す
 */
export function NextWaits({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const heading = waitsHeading(task.state, task.waits);
  if (heading === null) return null;
  return (
    <div className="task-next-waits" role="group" aria-label="完了待ち">
      <div className="task-next-waits-head">
        <span>{heading}</span>
        <button type="button" className="link-button" onClick={() => openTaskWaits(nav.projectId, task)}>
          直す…
        </button>
      </div>
      <ul className="task-next-waits-list">
        {task.waits.map((wait) => (
          <WaitRow key={wait.id} nav={nav} task={task} wait={wait} />
        ))}
      </ul>
    </div>
  );
}
