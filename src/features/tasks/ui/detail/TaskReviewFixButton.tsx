import "./TaskReviewFixButton.css";
import type { TaskState } from "@shared/chat/chatTask";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import { NO_FIX_CHECKS } from "@shared/tasks/findings";
import type { StartButton } from "@shared/tasks/startButtons";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import type { TaskDetail } from "@shared/tasks/types";
import { Notice } from "@/foundation/ui/kit/Notice";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { StalePromptReset } from "@/features/tasks/ui/settings/StalePromptNote";
import type { FrameHold } from "./next/frameHold";
import { ReturnedDraftNotice } from "./ReturnedDraftNotice";
import { TaskChatAiField } from "./TaskChatAiField";
import { StepStopField, TaskPromptField, TaskStartCard, TaskStartFrame } from "./TaskStartFrame";
import { fixButtonNoteOf, fixListOf } from "./taskReviewsModel";
import { chatMoveOf, chatStateTextOf, moveNoteOf, taskWorktreeLabel } from "./taskStartModel";
import { useReturnedDraft } from "./useReturnedDraft";
import { useTaskReviewFix, type TaskReviewFixState } from "./useTaskReviewFix";

interface TaskReviewFixButtonProps {
  projectId: number;
  detail: TaskDetail;
  button: StartButton;
  /** 止めた枠の状態（頼んで状態が移っても、開いている間は直す指摘の一覧を変えない） */
  state: TaskState;
  selectedIds: readonly number[];
  className: string;
  hold: FrameHold;
}

/**
 * 確認の状態の直すボタン（［仕様修正開始］・［実装後レビュー指摘を直す］）とポップオーバー。直す範囲の ☑ が 0 件のあいだは押せない。中身は頼むボタンと同じ組み立て:
 * 先頭の説明と直す指摘の一覧（どの回で出たか。古い回の ☑ も見えるように）→［どのチャットで］の枠（頼む先のチャット・頼むチャットの AI・頼む文・ステップを書いたら止まる）→［修正先の作業場所］の枠（仕様側は出さない）→
 * 下に固定した始めるボタン。予約を取りやめて選んだ内容が戻ってきたら、中を作り直して、その内容から始める
 */
export function TaskReviewFixButton(props: TaskReviewFixButtonProps) {
  const pop = usePopover();
  const returned = props.detail.start_drafts[props.button.kind] ?? null;
  const { key, discard } = useReturnedDraft(props.projectId, props.detail.task.number, props.button.kind, returned, pop.open);
  return <FixPopoverButton key={key} {...props} popover={pop} returned={returned} discard={discard} />;
}

function FixPopoverButton({
  projectId,
  detail,
  button,
  state,
  selectedIds,
  className,
  hold,
  popover,
  returned,
  discard,
}: TaskReviewFixButtonProps & { popover: ReturnType<typeof usePopover<HTMLButtonElement>>; returned: TaskStartDraft | null; discard: () => Promise<void> }) {
  const { anchor, ...pop } = popover;
  const f = useTaskReviewFix(projectId, detail, button, selectedIds, returned, discard);
  const close = () => {
    if (f.starting) return;
    pop.close();
    f.closed();
    hold.end();
  };
  const submit = () =>
    f.submit(() => {
      pop.close();
      f.closed();
      hold.finish();
    });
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
        disabled={selectedIds.length === 0}
        data-tip={selectedIds.length === 0 ? NO_FIX_CHECKS : undefined}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onClick={toggle}
      >
        {button.label}
        {selectedIds.length > 0 ? `（${selectedIds.length} 件）` : ""}
      </button>
      {pop.open && (
        <Popover anchor={anchor} align="end" label={button.title} title={button.title} className="task-start-pop" dismissable={!f.starting} onClose={close}>
          <TaskStartFrame submitLabel={f.submitLabel} canSubmit={f.canSubmit} error={f.error} onSubmit={submit}>
            {f.returned && <ReturnedDraftNotice disabled={f.starting} onReset={f.discardReturned} />}
            <p className="muted small">{fixButtonNoteOf(button.kind, selectedIds.length)}</p>
            <ul className="task-fix-list" aria-label="直す指摘">
              {fixListOf(state, detail.findings, selectedIds).map((item) => (
                <li key={item.id}>
                  <span className="task-fix-list-title">{item.title}</span>
                  <span className="muted small">{item.where}</span>
                </li>
              ))}
            </ul>
            <TaskStartCard>
              <FixTargetField f={f} />
              <TaskChatAiField ai={f.ai} />
              <TaskPromptField rows={6} value={f.text} onChange={f.setText} onSubmit={submit} />
              <StalePromptReset stale={f.stale} />
              {f.canStop && <StepStopField checked={f.stop} onChange={f.setStop} />}
            </TaskStartCard>
            {!f.isDocs && <FixPlaceCard f={f} />}
          </TaskStartFrame>
        </Popover>
      )}
    </>
  );
}

/**
 * どのチャットで: 直結チャットと新しいチャット。既存のチャットの作業場所の知らせは、選んだ行のすぐ下に出す（どのチャットの話か分かるように）。
 * 行の状態の文は、自動の再開待ちなら「自動の再開待ち」
 */
function FixTargetField({ f }: { f: TaskReviewFixState }) {
  const { stateOf } = useChatStates();
  return (
    <fieldset className="task-start-field">
      <legend className="field-label">どのチャットで</legend>
      {f.chats.map((c, i) => {
        const move = chatMoveOf(f.chatMoves, c.id);
        return (
          <div key={c.id} className="task-start-row">
            <label className="check">
              <input type="radio" name="task-fix-target" checked={f.target === c.id} onChange={() => f.pickTarget(c.id)} />
              <span className="task-start-choice">
                <span className="task-start-chat">
                  <ChatStateMark chat={c} />
                  <span className="task-start-chat-name">
                    <ChatLabel chat={c} />
                  </span>
                </span>
                <span className="muted small">
                  {i === 0 && "いちばん最近 · "}
                  {chatStateTextOf(c, STATE_LOOKS[stateOf(c)].label)}
                  {move && ` · ${moveNoteOf(move)}`}
                </span>
              </span>
            </label>
            {f.target === c.id && f.chatNotice && (
              <Notice look="boxed" className="task-start-notice task-start-row-notice" role="status">
                {f.chatNotice}
              </Notice>
            )}
          </div>
        );
      })}
      <label className="check">
        <input type="radio" name="task-fix-target" checked={f.target === "new"} onChange={() => f.pickTarget("new")} />
        <span>新しいチャットで始める</span>
      </label>
    </fieldset>
  );
}

/**
 * ［修正先の作業場所］の枠。作業場所を読み込んでいる間は、選んだチャットに関わらず「確認しています」の知らせだけを出す（読み終わって消える枠を一瞬見せず、
 * 既存のチャットを選んでいても、まだ頼めない理由が分かるように）。読み終わったら、新しいチャットで選ぶものがあるときだけ枠を出す
 */
function FixPlaceCard({ f }: { f: TaskReviewFixState }) {
  const { wpState } = f;
  if (wpState.loading) {
    return (
      <Notice look="boxed" className="task-start-notice" role="status">
        作業場所を確認しています…
      </Notice>
    );
  }
  if (f.target !== "new" || (wpState.availableWorktrees.length === 0 && wpState.notice === null)) return null;
  return (
    <TaskStartCard>
      <fieldset className="task-start-field">
        <legend className="field-label">修正先の作業場所</legend>
        {wpState.notice && (
          <Notice look="boxed" className="task-start-notice" role="status">
            {wpState.notice}
          </Notice>
        )}
        {wpState.availableWorktrees.map((w) => (
          <label key={w.path} className="check">
            <input type="radio" name="task-fix-place" checked={f.selectedPlace === w.path} onChange={() => f.pickPlace(w.path)} />
            <span className="task-start-choice">
              <span>{wpState.reviewed.kind === "worktree" && wpState.reviewed.worktree.path === w.path ? "レビュー時のワークツリー" : "ワークツリー"}</span>
              <span className="muted small">{taskWorktreeLabel(w)}</span>
            </span>
          </label>
        ))}
        <label className="check">
          <input type="radio" name="task-fix-place" checked={f.selectedPlace === "main"} onChange={() => f.pickPlace("main")} />
          <span>本体</span>
        </label>
      </fieldset>
    </TaskStartCard>
  );
}
