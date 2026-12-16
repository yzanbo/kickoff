import type { KeyboardEvent } from "react";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import { KeyHint, matchKeyOf, useCommandKeyProps } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { Notice } from "@/foundation/ui/kit/Notice";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { tasksKeys } from "@/features/tasks/ui/keys";
import { BranchNameField } from "./BranchNameField";
import { TaskChatAiField } from "./TaskChatAiField";
import { taskWorktreeLabel } from "./taskStartModel";
import type { TaskStartState } from "./useTaskStart";

/** どのチャットで: レビュー時は直結＋直結由来の親子チャット（実装場所一致のみ選択可）、ほかは直結チャット */
function TargetField({ s }: { s: TaskStartState }) {
  const { stateOf } = useChatStates();
  if (s.kind === "review") {
    const newBlocked = s.reviewWorkplace !== null && !s.reviewWorkplace.canStart;
    return (
      <fieldset className="task-start-field">
        <legend className="field-label">どのチャットで</legend>
        {s.reviewWorkplace?.unavailableReason && (
          <Notice look="boxed" className="task-review-wp-notice" role="status">
            実装した作業場所を確認できません: {s.reviewWorkplace.unavailableReason}
          </Notice>
        )}
        {s.reviewCandidates.map((item, i) => (
          <label key={item.chat.id} className={cx("check", item.disabled && "disabled")}>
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
                {STATE_LOOKS[stateOf(item.chat)].label}
                {` · ${item.workplaceLabel}`}
              </span>
              {item.disabledReason && <span className="task-start-disabled-reason small">{item.disabledReason}</span>}
            </span>
          </label>
        ))}
        <label className={cx("check", newBlocked && "disabled")}>
          <input
            type="radio"
            name="task-start-target"
            disabled={newBlocked}
            checked={s.target === "new"}
            onChange={() => s.pickTarget("new")}
          />
          <span className="task-start-choice">
            <span>新しいチャットで始める</span>
            {s.reviewWorkplace?.label && <span className="muted small">作業場所: {s.reviewWorkplace.label}</span>}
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
              {STATE_LOOKS[stateOf(chat)].label}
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
 * 作業場所（「実行する」で Git の作業場所があるとき: 新しいワークツリー・いまのまま。
 * 指摘修正を新しいチャットで頼み、実行・レビュー済みワークツリーがあるとき: そのワークツリー・本体）
 */
function PlaceField({ s }: { s: TaskStartState }) {
  const choice = s.placeChoice;
  if (choice === null) return null;
  if (choice.kind === "task_worktree") {
    return (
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
    );
  }
  return (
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
  );
}

/**
 * ポップオーバーの中身: どのチャットで・作業場所・頼む文（テンプレートから作った文。直せる）・始めるボタン。
 * 頼む文の欄では tasksKeys.start（既定は Enter）で始め、⇧Enter で改行する。ブランチの欄は Enter で始める（フォームを送る）。
 * 開いたら頼む文の欄にピントを置く（開いたボタンにピントが残ると、Enter でボタンが押されてポップオーバーが閉じる）。キャレットは頭のまま（長い文を頭から読めるように）
 */
export function TaskStartForm({ s, onStarted }: { s: TaskStartState; onStarted: () => void }) {
  const submit = () => s.start(onStarted);
  const onTextKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!matchKeyOf(e, tasksKeys.start)) return;
    consumeKey(e);
    submit();
  };
  const keyProps = useCommandKeyProps(tasksKeys.start, { disabled: !s.canStart });
  return (
    <form
      className="task-start-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <TargetField s={s} />
      <PlaceField s={s} />
      <TaskChatAiField ai={s.ai} />
      <Field label="頼む文">
        <textarea rows={7} autoFocus value={s.text} placeholder={s.loadingPrompt ? "頼み方を読んでいます…" : undefined} onChange={(e) => s.setText(e.target.value)} onKeyDown={onTextKeyDown} />
      </Field>
      <ErrorText message={s.error ?? s.promptsError} />
      <div className="task-start-actions">
        <button type="submit" className="btn btn-primary" data-size="sm" disabled={!s.canStart} {...keyProps}>
          {s.starting ? "始めています…" : s.submitLabel}
          <KeyHint command={tasksKeys.start} />
        </button>
      </div>
    </form>
  );
}
