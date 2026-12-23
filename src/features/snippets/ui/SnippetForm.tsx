import "./SnippetForm.css";
import { useRef, useState, type KeyboardEvent } from "react";
import { SNIPPET_LABEL_MAX, SNIPPET_TEXT_MAX, type NewSnippetBody, type SnippetScope } from "@shared/snippets/types";
import { isScopeEmpty, normalizeScope } from "@shared/snippets/snippets";
import type { ProjectGroup } from "@shared/projects/groups";
import { matchKeyOf, useCommandKeyProps } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Field } from "@/foundation/ui/kit/Field";
import { readSetting } from "@/foundation/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { UnsavedDraftNote } from "@/foundation/ui/kit/UnsavedDraftNote";
import { snippetsKeys } from "./keys";
import { storage } from "./storage";
import { draftInForm, sameSnippetDraft, type SnippetDraft } from "./snippetDraft";
import { SnippetScopeField } from "./SnippetScopeField";
import type { ScopeProject } from "./snippetScopes";

/**
 * 定型文の編集欄（名前（省略できる）・本文・使う範囲）。保存するキー（snippets.save。既定 ⌘Enter）で保存、やめるキー（snippets.cancel。既定 Esc）でやめる。
 * 書きかけは draftKey ごとに残し（欄が外れても・開き直しても戻す。戻したときは「保存していない書きかけ」）、保存した・やめたら消す。
 * 範囲はどこで開いても同じ欄（SnippetScopeField）。プロジェクト・グループを 1 つも選んでいなければ保存できない
 */
export function SnippetForm({
  draftKey,
  initial,
  projects,
  groups,
  here,
  saveLabel,
  onSave,
  onCancel,
}: {
  /** 書きかけを残す先（定型文の ID か、新規は snippetDraft.ts の newSnippetDraftKey） */
  draftKey: string;
  initial: NewSnippetBody;
  /** 範囲の選択肢・バッジに使うプロジェクト（サイドバーの並び） */
  projects: readonly ScopeProject[];
  /** 範囲の選択肢に使うプロジェクトのグループ（見出しの順） */
  groups: readonly ProjectGroup[];
  /** 開いているプロジェクト（共通も。アプリの設定なら null） */
  here: number | null;
  saveLabel: string;
  onSave: (body: NewSnippetBody) => Promise<void>;
  onCancel: () => void;
}) {
  const setting = storage.settings.formDraft(draftKey);
  const [stored, setStored] = useSetting(setting);
  // 開いたときに書きかけが残っていたか（「保存していない書きかけ」を出す）
  const [restored, setRestored] = useState(() => readSetting(setting) !== null);
  const base: SnippetDraft = { label: initial.label ?? "", text: initial.text, scope: initial.scope };
  const current = draftInForm(stored, base, draftKey);
  const { label, text, scope } = current;
  // 書き始める前と同じに戻したら、書きかけは残さない
  const write = (patch: Partial<SnippetDraft>) => {
    const next = { ...current, ...patch };
    setStored(sameSnippetDraft(next, base) ? null : next);
  };
  const setLabel = (value: string) => write({ label: value });
  const setText = (value: string) => write({ text: value });
  const setScope = (value: SnippetScope) => write({ scope: value });
  const discard = () => {
    setStored(null);
    setRestored(false);
  };
  /** やめる（キャンセル・やめるキー）: 書きかけを消して閉じる */
  const cancel = () => {
    setStored(null);
    onCancel();
  };
  const textRef = useRef<HTMLTextAreaElement>(null);
  useFieldMemory(setting.key, textRef);
  const action = useAction<"save">();
  const busy = action.busy !== null;
  const scopeMissing = isScopeEmpty(normalizeScope(scope));
  const canSave = text.trim() !== "" && !scopeMissing && !busy;
  // 保存できたら呼ぶ側が欄を閉じるので、実行中のままにする（失敗したら戻して押し直せる）
  const save = async () => {
    if (!canSave) return;
    const body = { label: label.trim() || null, text, scope: normalizeScope(scope) };
    if (await action.run("save", () => onSave(body), { keepBusy: true })) setStored(null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (matchKeyOf(e, snippetsKeys.save)) {
      consumeKey(e);
      void save();
    } else if (matchKeyOf(e, snippetsKeys.cancel)) {
      // パネル・ダイアログを閉じるキーに渡さず、編集だけをやめる
      consumeKey(e);
      cancel();
    }
  };
  // 「保存」の説明と読み上げに添える保存のキー（なければ添えない。選び足りないときは、その理由を説明にする）
  const saveKeyProps = useCommandKeyProps(snippetsKeys.save, { tip: scopeMissing ? "プロジェクトかグループを 1 つ以上選んでください" : undefined, disabled: !canSave });
  return (
    <div className="snippet-form card" onKeyDown={onKeyDown}>
      {restored && stored !== null && <UnsavedDraftNote onDiscard={discard} />}
      <Field label="名前（省略できます）" help="定型文の列のボタンに出す短い名前です。省くと本文の 1 行目を出します。">
        <input type="text" value={label} maxLength={SNIPPET_LABEL_MAX} placeholder="例: テストを流す" onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field label="本文" help="定型文の列の定型文を押すと、チャットの入力欄のキャレットの位置にこの本文が入ります（⌘クリックですぐ送ります）。">
        <textarea
          ref={textRef}
          className="snippet-form-text"
          value={text}
          maxLength={SNIPPET_TEXT_MAX}
          placeholder="例: テストを流して、落ちたら直して"
          autoFocus
          rows={4}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <SnippetScopeField scope={scope} onChange={setScope} projects={projects} groups={groups} here={here} />
      <ErrorText message={action.error} />
      <div className="snippet-form-actions">
        <button type="button" className="btn" onClick={cancel}>
          キャンセル
        </button>
        <button type="button" className="btn btn-primary" disabled={!canSave} {...saveKeyProps} onClick={() => void save()}>
          {busy ? "保存中…" : saveLabel}
        </button>
      </div>
    </div>
  );
}
