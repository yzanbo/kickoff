import { Check, X } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { matchKeyOf } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { useDraftHold } from "./sections/draftHold";
import { editedStepText, stepEditorRows } from "./taskStepsModel";

interface Props {
  initial: string;
  maxLength: number;
  className?: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}

/**
 * 複数行をそのまま編集できるステップ編集欄。
 * Enter（または mod+Enter）とフォーカス外れで保存、Shift+Enter で改行、Esc で取り消す。
 */
export function StepTextEditor({ initial, maxLength, className, onSubmit, onCancel }: Props) {
  const [value, setValue] = useState(initial);
  useDraftHold(value !== initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (document.activeElement !== ref.current) opener.current = document.activeElement;
    const el = ref.current;
    if (el) {
      el.focus();
      // 複数行ステップは詳細を誤って全消ししないよう末尾へカーソルを置き、1 行は全体を選ぶ
      if (initial.includes("\n")) {
        el.setSelectionRange(el.value.length, el.value.length);
      } else {
        el.select();
      }
    }
    return () => {
      const back = opener.current;
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    };
  }, []);

  const finish = (submit: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = submit ? editedStepText(value, initial) : null;
    if (next) onSubmit(next);
    else onCancel();
  };

  // ボタンを押したときにフォーカスが外れて先に確定されるのを防ぐ
  const keepFocus = (e: MouseEvent) => e.preventDefault();

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 日本語入力の変換確定は matchKeyOf が弾く。Shift+Enter は改行として残す
    if (!e.shiftKey && matchKeyOf(e, fieldKeys.commit)) {
      e.preventDefault();
      finish(true);
    } else if (matchKeyOf(e, fieldKeys.cancel)) {
      consumeKey(e, { immediate: true });
      finish(false);
    }
  };

  return (
    <span className={className ? `task-step-editor ${className}` : "task-step-editor"} onClick={(e) => e.stopPropagation()}>
      <textarea
        ref={ref}
        rows={stepEditorRows(value)}
        maxLength={maxLength}
        value={value}
        aria-label="ステップの文（Shift+Enter で改行）"
        className="task-step-textarea"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => finish(true)}
      />
      <IconButton
        size="sm"
        icon={Check}
        label="決定"
        command={fieldKeys.commit}
        iconSize={13}
        className="task-step-editor-ok"
        type="button"
        onMouseDown={keepFocus}
        onClick={() => finish(true)}
      />
      <IconButton
        size="sm"
        icon={X}
        label="取り消し"
        command={fieldKeys.cancel}
        iconSize={13}
        type="button"
        onMouseDown={keepFocus}
        onClick={() => finish(false)}
      />
    </span>
  );
}
