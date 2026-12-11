import { Sparkles } from "lucide-react";
import type { KeyboardEvent } from "react";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import { KeyHint, matchKeyOf, useCommandKeyProps } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { ChatLabel, ChatStateMark, useChatStates } from "@/features/chat/ui";
import { tasksKeys } from "@/features/tasks/ui/keys";
import { taskWorktreeLabel } from "./taskStartModel";
import type { TaskStartState } from "./useTaskStart";

/** どのチャットで: 直につないだチャット（最後に動いた順。いちばん上が既定）と「新しいチャットで始める」 */
function TargetField({ s }: { s: TaskStartState }) {
  const { stateOf } = useChatStates();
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
 * 作業場所（「実行する」で Git の作業場所があるとき: 新しいワークツリー（ブランチの名前は直せ、AI に案を考えてもらえる）・いまのまま。
 * レビューを新しいチャットで頼み、実行したチャットのワークツリーがあるとき: そのワークツリー・本体）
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
      {s.place === "new_worktree" && (
        <div className="task-start-branch">
          <input type="text" aria-label="ブランチの名前" value={s.branch} spellCheck={false} onChange={(e) => s.setBranch(e.target.value)} />
          {/* 押したときだけ軽い AI に 1 回聞く（タスクの名前と .md の頭から、task/0095-英語の短い名前）。聞いている間は待ちの形 */}
          {s.canSuggestBranch && (
            <button type="button" className="btn" data-size="sm" disabled={s.suggestingBranch} aria-busy={s.suggestingBranch || undefined} onClick={s.suggestBranch}>
              <Sparkles size={13} /> {s.suggestingBranch ? "考えています…" : "AI に考えてもらう"}
            </button>
          )}
        </div>
      )}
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
