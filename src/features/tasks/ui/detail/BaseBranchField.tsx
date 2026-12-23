import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { SelectOptions } from "@/foundation/ui/kit/SelectOptions";
import type { TaskStartState } from "./useTaskStart";

/** 「新しいワークツリー」の下の、元のブランチの欄（名前の欄の下。もうあるブランチの名前なら押せなくして理由を出す。選ぶものがなければ出さない） */
export function BaseBranchField({ base }: { base: TaskStartState["base"] }) {
  const { options, value, state, loading, error } = base;
  if (error !== undefined)
    return (
      <div className="task-base-field">
        <ErrorText message={`元のブランチの一覧を読めませんでした（${error.message}）`} />
        <button type="button" className="btn" data-size="sm" disabled={loading} onClick={base.reload}>
          読み直す
        </button>
      </div>
    );
  if (!loading && options.length === 0) return null;
  return (
    <div className="task-base-field">
      <Field label="元のブランチ" help={state.note}>
        <select value={value} disabled={loading || state.disabled} onChange={(e) => base.pick(e.target.value)}>
          {options.length === 0 ? <option value="">読んでいます…</option> : <SelectOptions options={options} />}
        </select>
      </Field>
    </div>
  );
}
