import "./TaskStartFrame.css";
import type { ReactNode } from "react";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";

/**
 * タスクを始めるポップオーバー（「実行する」など・「レビュー指摘を直す」）の中身の組み立て。
 * 中身だけをスクロールし、失敗の文と始めるボタン（actions）は下に固定する（AI の欄やブランチ名の提案を開いて長くなっても、ボタンをいつも見せる）。
 * 失敗の文はボタンのすぐ上に置く（スクロールの中に置くと、見えない所に出て、押しても始まらない理由が分からないことがあるため）
 */
export function TaskStartFrame({
  error,
  actions,
  onSubmit,
  children,
}: {
  error: string | undefined;
  actions: ReactNode;
  onSubmit: () => void;
  children: ReactNode;
}) {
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
        <ErrorText message={error} />
        <div className="task-start-actions">{actions}</div>
      </div>
    </form>
  );
}

/** 線で囲んだ枠（［どのチャットで］・［作業場所］）。見出しは中の欄の見出し（legend）をそのまま使い、枠の見出しを重ねない */
export function TaskStartCard({ children }: { children: ReactNode }) {
  return <div className="task-start-card">{children}</div>;
}
