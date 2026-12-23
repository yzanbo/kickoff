import "./GroupFilterNotice.css";
import { ListFilter } from "lucide-react";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import type { ProjectGroupFilter } from "./useProjectGroupFilter";

/**
 * プロジェクトのグループで絞り込んでいる印（全プロジェクトの画面の見出し・⌘⇧A の入力欄の横）。× で絞り込みを外す。
 * 絞り込んでいなければ何も出さない。filter は useVisibleProjects の groupFilter（同じ画面で数え直しにも使うので、呼ぶ側から渡す）
 */
export function GroupFilterNotice({ filter }: { filter: ProjectGroupFilter }) {
  if (!filter.active) return null;
  const names = filter.names.join("、");
  return (
    <span className="group-filter-notice" title={`グループで絞り込み中: ${names}（サイドバーの見出しの「グループ」で選び直せます）`}>
      <ListFilter size={12} aria-hidden />
      <span className="group-filter-notice-text">{names}</span>
      <CloseButton size="xs" label="グループの絞り込みを外す" iconSize={12} onClick={filter.clear} />
    </span>
  );
}
