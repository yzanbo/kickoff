import type { ReactNode } from "react";

/**
 * ボードの列・リストのまとまりの見出し（chip は印・名前・件数を入れた列の色のバッジ。状態の列は chatList の BucketChip、
 * タスクの状態の列は chat の TaskStateTone、下書きは ToneChip）。action は右端に置くもの
 */
export function ColumnHead({ chip, action }: { chip: ReactNode; action?: ReactNode }) {
  return (
    <header className="column-head">
      {chip}
      {action && <span className="spacer" />}
      {action}
    </header>
  );
}
