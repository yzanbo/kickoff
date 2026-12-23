import "./ProjectGroupLanes.css";
import { Folders } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { slotLabel, type GroupSlot } from "@shared/projects/groups";
import { FoldHead, type FoldLook } from "@/foundation/ui/kit/FoldHead";
import type { ProjectDrag } from "@/features/projects/ui";

/** プロジェクトのグループの見出しの見た目（件数は中のレーンの数） */
const FOLD_LANE_GROUP: FoldLook = { wrap: "board-project-group", head: "board-project-group-head", name: "board-project-group-name", count: "board-project-group-count", countInName: true, iconSize: 14 };

/** 全プロジェクトのボードの、プロジェクトのグループの見出しと中のレーン（children）。見出しへレーンを落とすと、そのグループに入れる */
export function ProjectGroupLanes({
  slot,
  count,
  open,
  onToggle,
  drag,
  onMenu,
  children,
}: {
  slot: GroupSlot;
  count: number;
  open: boolean;
  onToggle: () => void;
  drag: ProjectDrag | null;
  onMenu: (e: MouseEvent, slot: GroupSlot) => void;
  children: ReactNode;
}) {
  return (
    <section className={FOLD_LANE_GROUP.wrap} aria-label={slotLabel(slot)}>
      <FoldHead
        look={FOLD_LANE_GROUP}
        icon={Folders}
        open={open}
        onToggle={onToggle}
        label={<span className="board-lane-label">{slotLabel(slot)}</span>}
        count={count}
        title="プロジェクトのレーンを落とすと、このグループに入れる（右クリックでメニュー）"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) onToggle();
        }}
        onContextMenu={(e) => {
          e.stopPropagation();
          onMenu(e, slot);
        }}
        {...drag?.slotProps(slot?.id ?? null)}
      />
      {open && children}
    </section>
  );
}
