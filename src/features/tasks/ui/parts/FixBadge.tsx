import "./FixBadge.css";
import { Tag } from "@/foundation/ui/kit/Tag";
import { fixBadgeLabel } from "@/features/tasks/ui/taskStateModel";

/** 「直し」のバッジ（完了から戻したタスク。一覧の行と 1 件の画面の見出し。戻していなければ出さない） */
export function FixBadge({ count }: { count: number }) {
  const label = fixBadgeLabel(count);
  if (label === null) return null;
  return (
    <Tag className="task-fix" data-tip={`完了から戻した回数: ${count} 回`}>
      {label}
    </Tag>
  );
}
