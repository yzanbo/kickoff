import "./ClosingFields.css";
import { useId } from "react";
import type { ClosingResult } from "@shared/tasks/closing";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { CheckField } from "@/foundation/ui/kit/Field";
import { cx } from "@/foundation/ui/lib/cx";
import { archiveHelpOf, closingItemView, closingResultLines, waitingNoteOf, withChoice, withExtra, type ClosingItemView, type ClosingSelection } from "./closingModel";
import type { Closing } from "./useClosing";

/** 片付けの選び（チャットのアーカイブと、ワークツリーごとの残す/消す）。残っているものがなければ何も出さない */
export function ClosingFields({ closing, disabled }: { closing: Closing; disabled: boolean }) {
  const { plan, selection, setSelection, changed } = closing;
  if (plan === undefined) {
    return closing.error === undefined ? <span className="muted small">残っているものを調べています…</span> : <ErrorText message={`残っているワークツリーを調べられませんでした: ${closing.error}`} onRetry={closing.reload} />;
  }
  const waiting = waitingNoteOf(plan.waiting, closing.to);
  return (
    <div className="task-closing">
      {changed !== null && <Lines lines={[`${changed}。何も変えていないので、確かめてからもう一度押してください。`]} className="warn-text" role="alert" />}
      {plan.chats > 0 && (
        <CheckField label="つないだチャットもアーカイブする" help={archiveHelpOf(plan)} checked={selection.archive} disabled={disabled} onChange={(archive) => setSelection((s) => ({ ...s, archive }))} />
      )}
      {plan.items.map((item) => (
        <WorktreeField key={item.path} view={closingItemView(item, selection)} disabled={disabled} change={setSelection} />
      ))}
      {waiting !== null && <Lines lines={[waiting]} className="muted" />}
    </div>
  );
}

/** ワークツリー 1 つの選び（消すほうを選ぶと、失うものと、一緒に消せるものを出す） */
function WorktreeField({ view, disabled, change }: { view: ClosingItemView; disabled: boolean; change: (next: (s: ClosingSelection) => ClosingSelection) => void }) {
  const group = useId();
  const { path } = view;
  return (
    <fieldset className="task-closing-item" disabled={disabled}>
      <legend className="field-label" title={path}>
        ワークツリー「{view.name}」
      </legend>
      {view.options.map((o) => (
        <label key={o.value} className={cx("check", o.disabled && "disabled")}>
          <input type="radio" name={group} disabled={o.disabled} checked={view.choice === o.value} onChange={() => change((s) => withChoice(s, path, o.value))} />
          <span>{o.label}</span>
        </label>
      ))}
      {view.locked !== null && <Lines lines={[view.locked]} className="muted" />}
      {(view.notes.length > 0 || view.extras.length > 0) && (
        <div className="task-closing-more">
          <Lines lines={view.notes} className="warn-text" />
          {view.extras.map((c) => (
            <CheckField key={c.key} label={c.label} help={c.help} checked={c.checked} disabled={disabled} onChange={(on) => change((s) => withExtra(s, path, c.key, on))} />
          ))}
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
