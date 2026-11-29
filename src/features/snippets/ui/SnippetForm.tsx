import "./SnippetForm.css";
import { useRef, useState, type KeyboardEvent } from "react";
import { SNIPPET_LABEL_MAX, SNIPPET_TEXT_MAX, type NewSnippetBody } from "@shared/snippets/types";
import { consumeKey, isCancelKey, isKey } from "@/foundation/ui/lib/keys";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Field } from "@/foundation/ui/kit/Field";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import type { SnippetScope } from "./snippetScopes";
import { readSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { UnsavedDraftNote } from "@/foundation/ui/kit/UnsavedDraftNote";
import { storage } from "./storage";
import { sameSnippetDraft, type SnippetDraft } from "./snippetDraft";

/** 範囲を Segmented / select の値（文字）にする（null = すべてのプロジェクト） */
const scopeKey = (value: number | null) => (value === null ? "all" : String(value));
const scopeOf = (key: string) => (key === "all" ? null : Number(key));

/**
 * 定型文の編集欄（名前（省略できる）・本文・使う範囲）。⌘Enter で保存、Esc でやめる。
 * 書きかけは draftKey ごとに残し（欄が外れても・開き直しても戻す。戻したときは「保存していない書きかけ」）、保存した・やめたら消す。
 * 範囲の選択肢が 3 つまでなら並べたボタン（プロジェクト・共通の中: すべてのプロジェクト / このプロジェクトだけ）、多ければ選択欄
 * （設定: すべてのプロジェクト・共通・各プロジェクト。選択肢は snippetScopes）
 */
export function SnippetForm({
  draftKey,
  initial,
  scopes,
  saveLabel,
  onSave,
  onCancel,
}: {
  /** 書きかけを残す先（定型文の ID か、新規は snippetDraft.ts の newSnippetDraftKey） */
  draftKey: string;
  initial: NewSnippetBody;
  scopes: SnippetScope[];
  saveLabel: string;
  onSave: (body: NewSnippetBody) => Promise<void>;
  onCancel: () => void;
}) {
  const setting = storage.settings.formDraft(draftKey);
  const [stored, setStored] = useSetting(setting);
  // 開いたときに書きかけが残っていたか（「保存していない書きかけ」を出す）
  const [restored, setRestored] = useState(() => readSetting(setting) !== null);
  const base: SnippetDraft = { label: initial.label ?? "", text: initial.text, scope: scopeKey(initial.project_id) };
  const current = stored ?? base;
  const { label, text, scope } = current;
  // 書き始める前と同じに戻したら、書きかけは残さない
  const write = (patch: Partial<SnippetDraft>) => {
    const next = { ...current, ...patch };
    setStored(sameSnippetDraft(next, base) ? null : next);
  };
  const setLabel = (value: string) => write({ label: value });
  const setText = (value: string) => write({ text: value });
  const setScope = (value: string) => write({ scope: value });
  const discard = () => {
    setStored(null);
    setRestored(false);
  };
  /** やめる（キャンセル・Esc）: 書きかけを消して閉じる */
  const cancel = () => {
    setStored(null);
    onCancel();
  };
  const textRef = useRef<HTMLTextAreaElement>(null);
  useFieldMemory(`snippet:${draftKey}`, textRef);
  const action = useAction<"save">();
  const busy = action.busy !== null;
  const canSave = text.trim() !== "" && !busy;
  // 保存できたら呼ぶ側が欄を閉じるので、実行中のままにする（失敗したら戻して押し直せる）
  const save = async () => {
    if (!canSave) return;
    const body = { label: label.trim() || null, text, project_id: scopeOf(scope) };
    if (await action.run("save", () => onSave(body), { keepBusy: true })) setStored(null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isKey(e, "Enter", { meta: true })) {
      consumeKey(e);
      void save();
    } else if (isCancelKey(e)) {
      // パネル・ダイアログを閉じる Esc に渡さず、編集だけをやめる
      consumeKey(e);
      cancel();
    }
  };
  return (
    <div className="snippet-form card" onKeyDown={onKeyDown}>
      {restored && stored !== null && <UnsavedDraftNote onDiscard={discard} />}
      <Field label="名前（省略できます）" help="帯のボタンに出す短い名前です。省くと本文の 1 行目を出します。">
        <input type="text" value={label} maxLength={SNIPPET_LABEL_MAX} placeholder="例: テストを流す" onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label="本文" help="押すと入力欄のキャレットの位置に入ります（⌘クリックですぐ送ります）。">
        <textarea ref={textRef} className="snippet-form-text" value={text} maxLength={SNIPPET_TEXT_MAX} autoFocus rows={4} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field as="div" label="使う範囲">
        {scopes.length <= 3 ? (
          <Segmented
            label="使う範囲"
            value={scope}
            onChange={setScope}
            options={scopes.map((s) => ({
              value: scopeKey(s.value),
              label: s.label,
            }))}
          />
        ) : (
          <select value={scope} aria-label="使う範囲" onChange={(e) => setScope(e.target.value)}>
            {scopes.map((s) => (
              <option key={scopeKey(s.value)} value={scopeKey(s.value)}>
                {s.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <ErrorText message={action.error} />
      <div className="snippet-form-actions">
        <button type="button" className="btn" onClick={cancel}>
          キャンセル
        </button>
        <button type="button" className="btn btn-primary" disabled={!canSave} title="⌘Enter でも保存します" onClick={() => void save()}>
          {busy ? "保存中…" : saveLabel}
        </button>
      </div>
    </div>
  );
}
