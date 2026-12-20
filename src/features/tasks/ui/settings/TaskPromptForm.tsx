import { useRef } from "react";
import { stalePromptWordsOf, TASK_PROMPT_KIND_LABELS, TASK_PROMPT_PLACEHOLDERS, type TaskPrompt } from "@shared/tasks/prompts";
import { promptKindUsageText } from "@shared/tasks/startButtons";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { Field } from "@/foundation/ui/kit/Field";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { UnsavedDraftNote } from "@/foundation/ui/kit/UnsavedDraftNote";
import { StalePromptNote } from "./StalePromptNote";
import { useTaskPrompt } from "./useTaskPrompt";
import { TASK_PROMPT_ITEM_NAMES } from "@shared/tasks/settingsNames";

/** 欄の下の説明（差し込みと、空にしたとき） */
const FIELD_HELP = `差し込み: ${TASK_PROMPT_PLACEHOLDERS.map((p) => `${p.key} = ${p.meaning}`).join("・")}。空にして保存すると既定の文に戻ります。`;

/**
 * タスクの頼み方の 1 つの欄（ツールパネルのタスクの 1 件の画面のボタンで、チャットに送る文のもと）。
 * 送る前にボタンのポップオーバーで直せるので、ここはそのたびに書き直さなくてよい文を置く。既定から変えていれば［既定に戻す］。
 * 保存した文にいまの Kickoff にない言葉があれば知らせる（StalePromptNote）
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
        {promptKindUsageText(prompt.kind)}
        送る前に、ボタンのポップオーバーで直せます。{prompt.custom ? "" : "いまは既定の文です。"}
      </p>
      <div className="form">
        {/* 見るのは保存した文（ボタンが送るもと）。既定の文にはいまない言葉がないので、出るのは変えた文だけ。欄との間はフォームの間隔で空ける */}
        <StalePromptNote words={stalePromptWordsOf(prompt.text)}>
          <span className="muted small">下の［既定に戻す］で、いまの既定の文にできます。</span>
        </StalePromptNote>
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
