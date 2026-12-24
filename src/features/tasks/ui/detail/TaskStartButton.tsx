import "./TaskStartButton.css";
import type { TaskState } from "@shared/chat/chatTask";
import type { StartButton } from "@shared/tasks/startButtons";
import type { TaskDetail } from "@shared/tasks/types";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import type { FrameHold } from "./next/frameHold";
import { TaskStartForm } from "./TaskStartForm";
import { useTaskStart } from "./useTaskStart";

/**
 * 「次にやること」の枠の頼むボタン 1 つ。押すと確かめのポップオーバー（見出しはボタンごと。［どのチャットで］の枠（チャット・AI・頼む文・ステップを書いたら止まる）と［作業場所］の枠）。
 * 開いている間は枠を止める（hold。移した知らせでボタンが入れ替わると、ポップオーバーが閉じて書いた文が消えるため）。state は止めた枠の状態。
 * 始めている間（作業場所を移す確かめのダイアログも）は閉じない。開いたあとに始められなくなっていれば、始めたときにコアが断り、フォームに理由が出る
 */
export function TaskStartButton({
  projectId,
  detail,
  button,
  state,
  className,
  hold,
}: {
  projectId: number;
  detail: TaskDetail;
  button: StartButton;
  state: TaskState;
  className: string;
  hold: FrameHold;
}) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const s = useTaskStart(projectId, detail, button, state, pop.open);
  const close = () => {
    if (s.working) return;
    pop.close();
    s.closed();
    hold.end();
  };
  const started = () => {
    pop.close();
    s.closed();
    hold.finish();
  };
  const toggle = () => {
    if (pop.open) return close();
    hold.start();
    pop.setOpen(true);
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={className}
        data-size="sm"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={toggle}
      >
        {button.label}
      </button>
      {/* 始めている間と、［実装の作業場所をここにする］の確かめのダイアログを出している間は閉じない（ダイアログを押すのも外を押したことになるため） */}
      {pop.open && (
        <Popover anchor={anchor} align="end" label={button.title} title={button.title} className="task-start-pop" dismissable={!s.working} onClose={close}>
          <TaskStartForm s={s} onStarted={started} />
        </Popover>
      )}
    </>
  );
}
