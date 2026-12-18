import "./TaskStartFrame.css";
import type { KeyboardEvent, ReactNode } from "react";
import { STEP_STOP_TEXT } from "@shared/tasks/startButtons";
import { KeyHint, matchKeyOf, useCommandKeyProps } from "@/foundation/ui/commands";
import { consumeKey } from "@/foundation/ui/lib/keys";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Field } from "@/foundation/ui/kit/Field";
import { tasksKeys } from "@/features/tasks/ui/keys";

/**
 * タスクを始めるポップオーバー（見出しの横の頼むボタン・「レビュー指摘」の欄の直すボタン）の中身の組み立て。
 * 中身だけをスクロールし、失敗の文と始めるボタンは下に固定する（AI の欄やブランチ名の提案を開いて長くなっても、ボタンをいつも見せる）。
 * 失敗の文はボタンのすぐ上に置く（スクロールの中に置くと、見えない所に出て、押しても始まらない理由が分からないことがあるため）
 */
export function TaskStartFrame({
  submitLabel,
  canSubmit,
  error,
  onSubmit,
  children,
}: {
  submitLabel: string;
  canSubmit: boolean;
  error: string | undefined;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const keyProps = useCommandKeyProps(tasksKeys.start, { disabled: !canSubmit });
  return (
    <form
      className="task-start-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="task-start-body">{children}</div>
      <div className="task-start-footer">
        <ErrorText message={error} className="task-start-error" />
        <div className="task-start-actions">
          <button type="submit" className="btn btn-primary" data-size="sm" disabled={!canSubmit} {...keyProps}>
            {submitLabel}
            <KeyHint command={tasksKeys.start} />
          </button>
        </div>
      </div>
    </form>
  );
}

/** 線で囲んだ枠（［どのチャットで］・［作業場所］）。見出しは中の欄の見出し（legend）をそのまま使い、枠の見出しを重ねない */
export function TaskStartCard({ children }: { children: ReactNode }) {
  return <div className="task-start-card">{children}</div>;
}

/**
 * 頼む文の欄（テンプレートから作った文。直せる）。tasksKeys.start（既定は Enter）で始め、⇧Enter で改行する（変換中の Enter では始めない）。
 * 開いたらこの欄にピントを置く（開いたボタンにピントが残ると、Enter でボタンが押されてポップオーバーが閉じる）。キャレットは頭のまま（長い文を頭から読めるように）
 */
export function TaskPromptField({
  rows,
  value,
  placeholder,
  onChange,
  onSubmit,
}: {
  rows: number;
  value: string;
  placeholder?: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!matchKeyOf(e, tasksKeys.start)) return;
    consumeKey(e);
    onSubmit();
  };
  return (
    <Field label="頼む文">
      <textarea rows={rows} autoFocus value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
    </Field>
  );
}

/**
 * 「ステップを書いたら止まる」のチェック（移す先がステップ作成のボタンだけに出す。既定はオフ）。オンなら送るときに頼む文の最後に止まる文を足すので、
 * 足す文をチェックの下に小さく見せる（頼む文の欄には入れない）
 */
export function StepStopField({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="task-start-stop">
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>ステップを書いたら止まる</span>
      </label>
      <p className="task-start-stop-text muted small">足す文: {STEP_STOP_TEXT}</p>
    </div>
  );
}
