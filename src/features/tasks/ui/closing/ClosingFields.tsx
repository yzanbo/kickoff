import "./ClosingFields.css";
import { useId } from "react";
import { CHAT_CLEANUP_ACTION_LABELS, CHAT_CLEANUP_ACTIONS } from "@shared/chat/chatCleanup";
import { closingKey, type ClosingItem, type ClosingResult } from "@shared/tasks/closing";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CheckField } from "@/foundation/ui/kit/Field";
import { cx } from "@/foundation/ui/lib/cx";
import { chatCleanupHelpOf, closingItemView, closingResultLines, waitingNoteOf, withChoice, withExtra, withRemote, type ClosingSelection } from "./closingModel";
import { seeksRemoteOnly, showsItem, type RemoteChecks } from "./remoteChecksModel";
import type { Closing } from "./useClosing";

/** 片付けの選び（チャットの扱いと、ワークツリー・ブランチごとの残す/消す）。残っているものがなければ何も出さない */
export function ClosingFields({ closing, disabled }: { closing: Closing; disabled: boolean }) {
  const { plan, checks, selection, setSelection, changed } = closing;
  if (plan === undefined) {
    return closing.error === undefined ? <span className="muted small">残っているものを調べています…</span> : <ErrorText message={`残っているワークツリーを調べられませんでした: ${closing.error}`} onRetry={closing.reload} />;
  }
  const waiting = waitingNoteOf(plan.waiting, closing.to);
  return (
    <div className="task-closing">
      {changed !== null && <Lines lines={[`${changed}。何も変えていないので、確かめてからもう一度押してください。`]} className="warn-text" role="alert" />}
      {plan.chats > 0 && (
        <ChoiceField
          label={`タスクのチャット ${plan.chats} 件（子チャットも数えます）`}
          groupLabel="タスクのチャットをどうするか"
          help={chatCleanupHelpOf(selection.chats, plan.pinned)}
          value={selection.chats}
          options={CHAT_CLEANUP_ACTIONS.map((value) => ({ value, label: CHAT_CLEANUP_ACTION_LABELS[value], disabled }))}
          onChange={(chats) => setSelection((s) => ({ ...s, chats }))}
        />
      )}
      {plan.items.filter((item) => showsItem(item, checks)).map((item) => (
        <ItemField key={closingKey(item)} item={item} selection={selection} checks={checks} recheck={closing.recheck} disabled={disabled} change={setSelection} />
      ))}
      {seeksRemoteOnly(plan, checks) && <Lines lines={["GitHub 側だけに残ったブランチがないか、確かめています"]} className="muted" />}
      {waiting !== null && <Lines lines={[waiting]} className="muted" />}
    </div>
  );
}

/** 1 つの選び（消すほうを選ぶと、失うものと、一緒に消せるものを出す。GitHub 側だけのブランチは、消すかのチェックだけ） */
function ItemField({ item, selection, checks, recheck, disabled, change }: { item: ClosingItem; selection: ClosingSelection; checks: RemoteChecks; recheck: () => void; disabled: boolean; change: (next: (s: ClosingSelection) => ClosingSelection) => void }) {
  const group = useId();
  const view = closingItemView(item, selection, checks);
  const { remote } = view;
  return (
    <fieldset className="task-closing-item" disabled={disabled}>
      <legend className="field-label" title={view.path ?? undefined}>
        {view.title}
      </legend>
      <Lines lines={view.about} className="muted" />
      {view.options.map((o) => (
        <label key={o.value} className={cx("check", o.disabled && "disabled")}>
          <input type="radio" name={group} disabled={o.disabled} checked={view.choice === o.value} onChange={() => change((s) => withChoice(s, item, o.value))} />
          <span>{o.label}</span>
        </label>
      ))}
      {(view.notes.length > 0 || view.extras.length > 0 || remote !== null || view.remoteLines.length > 0) && (
        <div className={cx("task-closing-more", view.options.length === 0 && "task-closing-more-flush")}>
          <Lines lines={view.notes} className="warn-text" />
          {view.extras.map((c) => (
            <CheckField key={c.key} label={c.label} help={c.help} checked={c.checked} disabled={disabled} onChange={(on) => change((s) => withExtra(s, item, c.key, on))} />
          ))}
          {remote !== null && (
            <CheckField label={remote.label} help={remote.help} checked={remote.checked} disabled={disabled || remote.tip === null} className={cx(remote.tip === null && "disabled")} onChange={(on) => change((s) => withRemote(s, item, on ? remote.tip : null))} />
          )}
          {remote?.retry && (
            <button type="button" className="btn task-closing-retry" data-size="sm" disabled={disabled} onClick={recheck}>
              もう一度確かめる
            </button>
          )}
          <Lines lines={view.remoteLines} className="muted" />
        </div>
      )}
    </fieldset>
  );
}

/** 前回の片付けの結果（できなかったことと、済んだこと） */
export function ClosingResultNote({ result }: { result: ClosingResult }) {
  const { failed, kept, done } = closingResultLines(result);
  return (
    <>
      <Lines lines={failed} className="error" role="alert" />
      <Lines lines={kept} className="warn-text" />
      <Lines lines={done} className="muted" />
    </>
  );
}

function Lines({ lines, className, role }: { lines: readonly string[]; className: string; role?: "alert" }) {
  if (lines.length === 0) return null;
  return (
    <ul className={cx("task-closing-lines small", className)} role={role}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
