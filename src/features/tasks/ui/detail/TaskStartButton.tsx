import "./TaskStartButton.css";
import { useState } from "react";
import type { TaskState } from "@shared/chat/chatTask";
import type { StartButton } from "@shared/tasks/startButtons";
import type { TaskDetail } from "@shared/tasks/types";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { LockChatButton } from "@/features/tasks/ui/parts/LockChatButton";
import { TaskStartForm } from "./TaskStartForm";
import { startLockOf, startRowOf } from "./taskStartModel";
import { useTaskStart } from "./useTaskStart";

/**
 * 1 件の画面の頼むボタン（見出しの下の行の右端。状態ごとの並びは @shared/tasks/startButtons。仕様レビュー修正済みは［再レビュー］［設計を頼む］［実行する］の 3 つ。
 * ロック中は前にロックしているチャットを開くボタン。どちらもない状態には何も出さない。startRowOf）。始めている間は、始めたときの状態で並べる
 * （ボタンの移す先へ移した知らせでボタンが入れ替わり、始めているポップオーバーが閉じる前に消えないように）
 */
export function TaskStartButtons({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const [frozen, setFrozen] = useState<TaskState | null>(null);
  const state = frozen ?? detail.task.state;
  const row = startRowOf(state, detail.task.lock);
  if (row === null) return null;
  return (
    <div className="task-start">
      {row.lockChat && <LockChatButton projectId={projectId} task={detail.task} open={row.lockChat} />}
      {row.buttons.map((b) => (
        <TaskStartButton key={b.kind} projectId={projectId} detail={detail} button={b} state={state} freeze={setFrozen} />
      ))}
    </div>
  );
}

/**
 * 頼むボタン 1 つ。押すと確かめのポップオーバー（見出しはボタンごと。［どのチャットで］の枠（チャット・AI・頼む文・ステップを書いたら止まる）と［作業場所］の枠）。
 * 始めている間（作業場所を移す確かめのダイアログも）は外を押しても閉じない。ロック中は押せず、乗せると作業中のチャットを出す（開いているあいだは除く。startLockOf）
 */
function TaskStartButton({
  projectId,
  detail,
  button,
  state,
  freeze,
}: {
  projectId: number;
  detail: TaskDetail;
  button: StartButton;
  state: TaskState;
  freeze: (state: TaskState | null) => void;
}) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const s = useTaskStart(projectId, detail, button, state, freeze, pop.open);
  const blocked = startLockOf(detail.task.lock, pop.open);
  const close = () => {
    pop.close();
    s.closed();
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="btn btn-primary"
        data-size="sm"
        disabled={blocked !== null}
        data-tip={blocked ?? undefined}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={pop.toggle}
      >
        {button.label}
      </button>
      {/* 始めている間と、［実装の作業場所をここにする］の確かめのダイアログを出している間は閉じない（ダイアログを押すのも外を押したことになるため） */}
      {pop.open && (
        <Popover anchor={anchor} align="end" label={button.title} title={button.title} className="task-start-pop" dismissable={!s.working} onClose={close}>
          <TaskStartForm s={s} onStarted={close} />
        </Popover>
      )}
    </>
  );
}
