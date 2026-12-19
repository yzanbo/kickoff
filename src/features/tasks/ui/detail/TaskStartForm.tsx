import { STATE_LOOKS } from "@shared/chat/stateLooks";
import { cx } from "@/foundation/ui/lib/cx";
import { Notice } from "@/foundation/ui/kit/Notice";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { StalePromptReset } from "@/features/tasks/ui/settings/StalePromptNote";
import { BranchNameField } from "./BranchNameField";
import { TaskChatAiField } from "./TaskChatAiField";
import { StepStopField, TaskPromptField, TaskStartCard, TaskStartFrame } from "./TaskStartFrame";
import { chatStateTextOf, taskWorktreeLabel } from "./taskStartModel";
import type { TaskStartState } from "./useTaskStart";

/**
 * どのチャットで: 実装後レビューは直結＋直結由来の親子チャット（実装場所一致のみ選択可。選べない理由・作業場所は行に添え、作業場所が違う・記録を確かめられない行には
 * ［実装の作業場所をここにする］を出す）、ほか（仕様側も）は直結チャット。行の状態の文は、自動の再開待ちなら「自動の再開待ち」
 */
function TargetField({ s }: { s: TaskStartState }) {
  const { stateOf } = useChatStates();
  if (s.kind === "review") {
    const w = s.reviewWorkplace;
    return (
      <fieldset className="task-start-field">
        <legend className="field-label">どのチャットで</legend>
        {w?.kind === "pick" && (
          <Notice look="boxed" className="task-start-notice" role="status">
            実装した作業場所を確認できません: {w.reason}
            <br />
            新しいチャットで始めるときは、選んだ作業場所を実装の作業場所として記録してから頼みます。
          </Notice>
        )}
        {s.reviewCandidates.map((item, i) => (
          <div key={item.chat.id} className="task-start-row">
            <label className={cx("check", item.disabled && "disabled")}>
              <input
                type="radio"
                name="task-start-target"
                disabled={item.disabled}
                checked={s.target === item.chat.id}
                onChange={() => s.pickTarget(item.chat.id)}
              />
              <span className="task-start-choice">
                <span className="task-start-chat">
                  <ChatStateMark chat={item.chat} />
                  <span className="task-start-chat-name">
                    <ChatLabel chat={item.chat} />
                  </span>
                </span>
                <span className="muted small">
                  {i === 0 && "いちばん最近 · "}
                  {chatStateTextOf(item.chat, STATE_LOOKS[stateOf(item.chat)].label)}
                  {` · ${item.workplaceLabel}`}
                </span>
                {item.disabledReason && <span className="task-start-disabled-reason small">{item.disabledReason}</span>}
              </span>
            </label>
            {item.implHere && (
              <button type="button" className="btn task-start-row-action" data-size="sm" disabled={s.working} onClick={() => s.setImplHere(item)}>
                実装の作業場所をここにする
              </button>
            )}
          </div>
        ))}
        <label className="check">
          <input type="radio" name="task-start-target" checked={s.target === "new"} onChange={() => s.pickTarget("new")} />
          <span className="task-start-choice">
            <span>新しいチャットで始める</span>
            {w?.kind === "impl" && <span className="muted small">作業場所: {w.label}</span>}
          </span>
        </label>
      </fieldset>
    );
  }
  return (
    <fieldset className="task-start-field">
      <legend className="field-label">どのチャットで</legend>
      {s.chats.map((chat, i) => (
        <label key={chat.id} className="check">
          <input type="radio" name="task-start-target" checked={s.target === chat.id} onChange={() => s.pickTarget(chat.id)} />
          <span className="task-start-choice">
            <span className="task-start-chat">
              <ChatStateMark chat={chat} />
              <span className="task-start-chat-name">
                <ChatLabel chat={chat} />
              </span>
            </span>
            <span className="muted small">
              {i === 0 && "いちばん最近 · "}
              {chatStateTextOf(chat, STATE_LOOKS[stateOf(chat)].label)}
            </span>
          </span>
        </label>
      ))}
      <label className="check">
        <input type="radio" name="task-start-target" checked={s.target === "new"} onChange={() => s.pickTarget("new")} />
        <span>新しいチャットで始める</span>
      </label>
    </fieldset>
  );
}

/**
 * ［作業場所］の枠（「実行する」で Git の作業場所があるとき: 新しいワークツリー・いまのまま。
 * 実装後レビュー修正中の［続ける］を新しいチャットで頼み、実行・レビュー済みワークツリーがあるとき: そのワークツリー・本体）。選ぶものがなければ枠ごと出さない
 */
function PlaceCard({ s }: { s: TaskStartState }) {
  const choice = s.placeChoice;
  if (choice === null) return null;
  return (
    <TaskStartCard>
      {choice.kind === "task_worktree" ? (
        <fieldset className="task-start-field">
          <legend className="field-label">作業場所</legend>
          <label className="check">
            <input type="radio" name="task-start-place" checked={s.place === "task_worktree"} onChange={() => s.pickPlace("task_worktree")} />
            <span className="task-start-choice">
              実行したチャットのワークツリー
              <span className="muted small">{taskWorktreeLabel(choice.worktree)}</span>
            </span>
          </label>
          <label className="check">
            <input type="radio" name="task-start-place" checked={s.place === "current"} onChange={() => s.pickPlace("current")} />
            <span className="task-start-choice">
              本体
              <span className="muted small">実行した変更が見えないことがあります</span>
            </span>
          </label>
        </fieldset>
      ) : (
        <fieldset className="task-start-field">
          <legend className="field-label">作業場所</legend>
          <label className="check">
            <input type="radio" name="task-start-place" checked={s.place === "new_worktree"} disabled={choice.blocked !== null} onChange={() => s.pickPlace("new_worktree")} />
            <span className="task-start-choice">
              新しいワークツリー
              {choice.blocked !== null && <span className="muted small">{choice.blocked}</span>}
            </span>
          </label>
          {s.place === "new_worktree" && <BranchNameField b={s.branch} projectId={s.projectId} common={s.common} />}
          <label className="check">
            <input type="radio" name="task-start-place" checked={s.place === "current"} onChange={() => s.pickPlace("current")} />
            <span>いまのまま</span>
          </label>
        </fieldset>
      )}
    </TaskStartCard>
  );
}

/**
 * 実装後レビューで実装した作業場所を確かめられないときの、新しいチャットの［作業場所］の枠（本体か、いまあって使えるワークツリー）。
 * 選んだ作業場所は、頼む前に実装の作業場所として記録する（上の知らせに書く）。ほかのときは出さない
 */
function ReviewPlaceCard({ s }: { s: TaskStartState }) {
  const w = s.reviewWorkplace;
  if (w?.kind !== "pick" || s.target !== "new") return null;
  return (
    <TaskStartCard>
      <fieldset className="task-start-field">
        <legend className="field-label">作業場所</legend>
        {w.options.map((o) => (
          <label key={o.value} className="check">
            <input type="radio" name="task-start-review-place" checked={s.reviewPlace === o.value} onChange={() => s.pickReviewPlace(o.value)} />
            {o.label === null ? (
              <span>本体</span>
            ) : (
              <span className="task-start-choice">
                <span>ワークツリー</span>
                <span className="muted small">{o.label}</span>
              </span>
            )}
          </label>
        ))}
      </fieldset>
    </TaskStartCard>
  );
}

/**
 * ポップオーバーの中身: ［どのチャットで］の枠（頼む先のチャット・頼むチャットの AI・頼む文・ステップを書いたら止まる）→［作業場所］の枠 → 下に固定した始めるボタン。
 * 頼む文は選んだチャットに送るので同じ枠に入れ、作業場所は選んだチャットで選択肢が変わるのでその下に置く（上から順に決まり、下で選んでも上の選びが変わらない）。
 * ブランチの欄は Enter で始める（フォームを送る）
 */
export function TaskStartForm({ s, onStarted }: { s: TaskStartState; onStarted: () => void }) {
  const submit = () => s.start(onStarted);
  return (
    <TaskStartFrame submitLabel={s.starting ? "始めています…" : s.submitLabel} canSubmit={s.canStart} error={s.error ?? s.promptsError} onSubmit={submit}>
      <TaskStartCard>
        <TargetField s={s} />
        <TaskChatAiField ai={s.ai} />
        <TaskPromptField rows={7} value={s.text} placeholder={s.loadingPrompt ? "頼み方を読んでいます…" : undefined} onChange={s.setText} onSubmit={submit} />
        <StalePromptReset stale={s.stale} />
        {s.canStop && <StepStopField checked={s.stop} onChange={s.setStop} />}
      </TaskStartCard>
      <PlaceCard s={s} />
      <ReviewPlaceCard s={s} />
    </TaskStartFrame>
  );
}
