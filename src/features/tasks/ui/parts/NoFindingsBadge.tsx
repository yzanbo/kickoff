import "./NoFindingsBadge.css";
import { noFindingsLabelOf } from "@shared/tasks/findings";
import type { TaskSummary } from "@shared/tasks/types";
import { Tag } from "@/foundation/ui/kit/Tag";

/**
 * 「仕様レビュー指摘なし」「実装後レビュー指摘なし」のバッジ（確認の状態で、直す範囲に未対応の指摘が 0 件のとき。一覧の行と 1 件の画面の見出し）。
 * AI は指摘がなくても確認の状態で止まるので、「もう直すものがないので先へ進めてよい」ことを人に見せる
 */
export function NoFindingsBadge({ task }: { task: Pick<TaskSummary, "state" | "fix_scope_open_count"> }) {
  const label = noFindingsLabelOf(task.state, task.fix_scope_open_count);
  if (label === null) return null;
  return (
    <Tag className="task-no-findings" data-tip="直す範囲に未対応の指摘はありません（先へ進めてよい）">
      {label}
    </Tag>
  );
}
