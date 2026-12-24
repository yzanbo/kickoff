import { useRef, useState, type KeyboardEvent } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { readSetting, writeSetting, type Setting } from "@/foundation/ui/storage";
import { useFieldMemory } from "@/foundation/ui/hooks/useFieldMemory";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { nextDraft, showsUnsaved } from "@/foundation/ui/lib/savedDraft";
import { commitValue, followValue } from "./commitText";
import { fieldKeys } from "./keys";
import { UnsavedDraftNote } from "./UnsavedDraftNote";

interface Props {
  value: string;
  onCommit: (value: string) => void;
  /** 複数行の欄（textarea。Enter は改行で、欄の外を押す・複数行の欄で決めるキー fieldKeys.commitMultiline（⌘Enter）で保存） */
  multiline?: boolean;
  /** 空では保存しない（空にして外へ出たら元の値に戻す） */
  required?: boolean;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  rows?: number;
  className?: string;
  "aria-label"?: string;
  /**
   * 書きかけを残す先（storage の draftText。渡すと、保存しないまま欄が外れても書きかけを戻し、戻したときは「保存していない書きかけ」を出す。
   * 離れる前に書いていればピントとキャレットも戻す）
   */
  draft?: Setting<string | null>;
}

/**
 * 打つたびには保存せず、欄の外を押した・決めるキー（fieldKeys.commit。Enter）で、変わっていれば保存する入力欄（前後の空白は除く）。
 * 書きかけがあるときのやめるキー（fieldKeys.cancel。Esc）は元の値に戻すだけで、なければ外側（ダイアログを閉じるなど）に渡す。
 * ピントのある間は、ほかで値が変わっても書きかけを書き換えない（commitText.ts）
 */
export function CommitInput({ value, onCommit, multiline = false, required = false, draft, ...rest }: Props) {
  // 残していた書きかけがあれば、それから始める（「保存していない書きかけ」を出す）
  const [restored, setRestored] = useState(() => (draft ? readSetting(draft) : null));
  const [text, setTextState] = useState(restored ?? value);
  const [base, setBase] = useState(value);
  const [focused, setFocused] = useState(false);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useFieldMemory(draft?.key, fieldRef);
  const setText = (next: string) => {
    setTextState(next);
    if (draft) writeSetting(draft, nextDraft(next, value));
  };
  // 保存した・ほかで変わった値に合わせ直す
  const follow = followValue({ text, base, value, focused });
  if (follow) {
    setBase(follow.base);
    setTextState(follow.text);
  }
  const commit = () => {
    const next = commitValue({ text, base, value }, { required });
    if (next !== null) onCommit(next);
    else if (required && text.trim() === "") setTextState(value);
    // 保存した（変わっていなかった）ら、書きかけは残さない
    if (draft) writeSetting(draft, null);
    setRestored(null);
  };
  const discard = () => {
    setTextState(value);
    if (draft) writeSetting(draft, null);
    setRestored(null);
  };
  const unsaved = showsUnsaved(restored !== null, draft && text !== value ? text : null, value);
  const common = {
    ...rest,
    ref: fieldRef,
    value: text,
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);
      commit();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (matchKeyOf(e, multiline ? fieldKeys.commitMultiline : fieldKeys.commit)) {
        e.preventDefault();
        commit();
      } else if (text !== value && matchKeyOf(e, fieldKeys.cancel)) {
        // 元の値に戻すだけにする（同じ Esc でダイアログまで閉じると、ピントが外れたときに、やめたはずの書きかけを保存する）
        consumeKey(e, { immediate: true });
        discard();
      }
    },
  };
  const field = multiline ? <textarea {...common} onChange={(e) => setText(e.target.value)} /> : <input {...common} onChange={(e) => setText(e.target.value)} />;
  return unsaved ? (
    <>
      {field}
      <UnsavedDraftNote onDiscard={discard} />
    </>
  ) : (
    field
  );
}
