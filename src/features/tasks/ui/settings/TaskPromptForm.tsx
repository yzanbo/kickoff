import { useRef } from "react";
import { TASK_PROMPT_KIND_LABELS, TASK_PROMPT_PLACEHOLDERS, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { Field } from "@/foundation/ui/kit/Field";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { UnsavedDraftNote } from "@/foundation/ui/kit/UnsavedDraftNote";
import { useTaskPrompt } from "./useTaskPrompt";
import { TASK_PROMPT_ITEM_NAMES } from "@shared/tasks/settingsNames";

/** 種類ごとの説明（どの状態のボタンで送るか） */
const DESCRIPTIONS: Record<TaskPromptKind, string> = {
  spec_review: "仕様作成のタスクの［仕様レビュー開始］・仕様レビュー修正済みのタスクの［再レビュー］と、仕様レビュー中のタスクの［続ける］で送る文です（押すとタスクは仕様レビュー中に移ります）。",
  spec_fix: "仕様レビュー確認で ☑ を付けた指摘の［仕様修正開始］と、仕様レビュー修正中のタスクの［続ける］で送る文です（押すとタスクは仕様レビュー修正中に移ります）。",
  execute: "実装待ち・仕様レビュー修正済みのタスクの［実行する］で送る文です（押すとタスクは実装ステップ作成に移ります）。",
  continue: "実装中・実装後レビュー修正中のタスクの［続ける］で送る文です。",
  review: "実装後レビュー待ち・実装後レビュー修正済みのタスクの［実装後レビューを頼む］と、実装後レビュー中のタスクの［続ける］で送る文です（押すとタスクは実装後レビュー中に移ります）。",
  review_fix: "実装後レビュー確認で ☑ を付けた指摘の［実装後レビュー指摘を直す］で送る文です（押すとタスクは実装後レビュー修正ステップ作成に移ります）。",
};

/** 欄の下の説明（差し込みと、空にしたとき） */
const FIELD_HELP = `差し込み: ${TASK_PROMPT_PLACEHOLDERS.map((p) => `${p.key} = ${p.meaning}`).join("・")}。空にして保存すると既定の文に戻ります。`;

/**
 * タスクの頼み方の 1 つの欄（ツールパネルのタスクの 1 件の画面のボタンで、チャットに送る文のもと）。
 * 送る前にボタンのポップオーバーで直せるので、ここはそのたびに書き直さなくてよい文を置く。既定から変えていれば［既定に戻す］
 */
export function TaskPromptForm({ projectId, prompt }: { projectId: number; prompt: TaskPrompt }) {
  const { draft, setDraft, dirty, save, submit, reset, unsaved, discard, memoryKey } = useTaskPrompt(projectId, prompt);
  // 離れる前に書いていたら、戻ったときにピントとキャレットを戻す
  const textRef = useRef<HTMLTextAreaElement>(null);
  useFieldMemory(memoryKey, textRef);
  const label = TASK_PROMPT_KIND_LABELS[prompt.kind];
  const saving = save.busy !== null;
  return (
    <section className="section">
      <h2>{label}</h2>
      <p className="muted small">
        {DESCRIPTIONS[prompt.kind]}
        送る前に、ボタンのポップオーバーで直せます。{prompt.custom ? "" : "いまは既定の文です。"}
      </p>
      <div className="form">
        <Field label={TASK_PROMPT_ITEM_NAMES[prompt.kind].label} help={FIELD_HELP}>
          {unsaved && <UnsavedDraftNote onDiscard={discard} />}
          <textarea ref={textRef} rows={6} value={draft} maxLength={TASK_TEXT_MAX} onChange={(e) => setDraft(e.target.value)} />
        </Field>
        <DialogActions align="start">
          <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={() => void save.run("save", submit, { done: "保存しました" })}>
            {saving ? "保存中…" : "保存"}
          </button>
          {prompt.custom && (
            <button type="button" className="btn" disabled={saving} onClick={() => void save.run("save", reset, { done: "既定の文に戻しました" })}>
              既定に戻す
            </button>
          )}
          <ResultMessage result={save.result} />
        </DialogActions>
      </div>
    </section>
  );
}
