import "./TaskStartButton.css";
import type { TaskState } from "@shared/chat/chatTask";
import type { StartButton } from "@shared/tasks/startButtons";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import type { TaskDetail } from "@shared/tasks/types";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import type { FrameHold } from "./next/frameHold";
import { TaskStartForm } from "./TaskStartForm";
import { useDraftKey } from "./useReturnedDraft";
import { useTaskStart } from "./useTaskStart";

interface TaskStartButtonProps {
  projectId: number;
  detail: TaskDetail;
  button: StartButton;
  state: TaskState;
  className: string;
  hold: FrameHold;
}

/**
 * 「次にやること」の枠の頼むボタン 1 つ。押すと確かめのポップオーバー（見出しはボタンごと。［どのチャットで］の枠（チャット・AI・頼む文・ステップを書いたら止まる）と［作業場所］の枠）。
 * 開いている間は枠を止める（hold。移した知らせでボタンが入れ替わると、ポップオーバーが閉じて書いた文が消えるため）。state は止めた枠の状態。
 * 始めている間（確かめのダイアログも）は閉じない。開いたあとに始められなくなっていれば、始めたときにコアが断り、フォームに理由が出る。
 * 予約を取りやめて選んだ内容が戻ってきたら、中を作り直して、その内容から始める
 */
export function TaskStartButton(props: TaskStartButtonProps) {
  const pop = usePopover();
  const returned = props.detail.start_drafts[props.button.kind] ?? null;
  return <StartPopoverButton key={useDraftKey(returned, pop.open)} {...props} popover={pop} returned={returned} />;
}

function StartPopoverButton({ projectId, detail, button, state, className, hold, popover, returned }: TaskStartButtonProps & { popover: ReturnType<typeof usePopover<HTMLButtonElement>>; returned: TaskStartDraft | null }) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = popover;
  const s = useTaskStart(projectId, detail, button, state, pop.open, returned);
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
