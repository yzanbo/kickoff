import { Archive } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useCommandKeys } from "@/foundation/ui/commands";
import { paletteFilterKeys } from "@/foundation/ui/kit/keys";
import { PillGroup } from "@/foundation/ui/kit/PillGroup";
import { cycleValue } from "@/foundation/ui/lib/cycleValue";
import { ProjectMarkedName } from "@/features/projects/ui";

/** 絞り込むプロジェクト（"all" = すべて） */
export type ProjectFilterValue = number | "all";

export interface ProjectFilterOption {
  id: number;
  name: string;
  count: number;
  archived: boolean;
}

/**
 * ⌘⇧A の一覧をプロジェクトで絞り込む行: 「すべて」と、チャットのあるプロジェクトの切り替え（数を添える。サイドバーの並び）。
 * 右端に、渡した切り替え（toggles。プロジェクトごとにまとめる）と、アーカイブ済みのプロジェクトを出すかの切り替え（アーカイブ済みのプロジェクトがあるときだけ）。
 * 入力欄の絞り込みのキー（paletteFilterKeys。既定は Tab / ⇧Tab）でも順に切り替える
 */
export function PaletteProjectFilter({
  value,
  total,
  options,
  onChange,
  archivedCount,
  showArchived,
  onToggleArchived,
  toggles,
}: {
  value: ProjectFilterValue;
  total: number;
  options: ProjectFilterOption[];
  onChange: (value: ProjectFilterValue) => void;
  /** アーカイブ済みのプロジェクトの数（0 なら切り替えを出さない） */
  archivedCount: number;
  showArchived: boolean;
  onToggleArchived: () => void;
  /** アーカイブ済みの切り替えの前に置く切り替え */
  toggles?: ReactNode;
}) {
  // 読み上げの名前に、切り替えるキーを添える（キーのないものは省く）
  const nextKey = useCommandKeys(paletteFilterKeys.next);
  const previousKey = useCommandKeys(paletteFilterKeys.previous);
  const cycleKeys = [nextKey, previousKey].filter(Boolean).join(" / ");
  return (
    <div className="palette-filters bar">
      <PillGroup<ProjectFilterValue>
        className="palette-projects"
        pillClassName="palette-project pill"
        label={cycleKeys ? `プロジェクトで絞り込む（${cycleKeys} で切り替え）` : "プロジェクトで絞り込む"}
        mode="single"
        selected={[value]}
        pills={[
          {
            key: "all",
            label: (
              <>
                すべて
                <span className="palette-project-count">{total}</span>
              </>
            ),
          },
          ...options.map((p) => ({
            key: p.id,
            className: p.archived ? "archived" : undefined,
            title: p.archived ? `${p.name}（アーカイブ済み）` : p.name,
            label: (
              <>
                <ProjectMarkedName project={p} nameClassName="palette-project-name" />
                <span className="palette-project-count">{p.count}</span>
              </>
            ),
          })),
        ]}
        onChange={([next]) => onChange(next)}
      />
      {toggles}
      {archivedCount > 0 && (
        <button
          type="button"
          className={cx("palette-toggle pill", showArchived && "active")}
          aria-pressed={showArchived}
          title={showArchived ? "アーカイブ済みのプロジェクトのチャットを隠す" : `アーカイブ済みのプロジェクト（${archivedCount} 件）のチャットも出す`}
          onClick={onToggleArchived}
        >
          <Archive size={12} aria-hidden />
          アーカイブ済み
        </button>
      )}
    </div>
  );
}

/** 絞り込みのキー（paletteFilterKeys）で、いまの絞り込みの次（step 1）・前（step -1）へ（端では反対の端へ回る） */
export function cycleProjectFilter(value: ProjectFilterValue, options: ProjectFilterOption[], step: 1 | -1): ProjectFilterValue {
  return cycleValue<ProjectFilterValue>(["all", ...options.map((p) => p.id)], value, step);
}
