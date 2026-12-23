import "./ProjectSection.css";
import { Folders } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { StateCounts } from "@shared/chat/stateCounts";
import { slotLabel, type GroupSlot } from "@shared/projects/groups";
import type { ProjectDrag, SlotReorder } from "@/features/projects/ui";
import { FoldHead } from "@/foundation/ui/kit/FoldHead";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { HeadCounts } from "./HeadCounts";
import { FOLD_PROJECT_GROUP } from "./foldLooks";
import type { NavSection } from "./navSectionsModel";

/**
 * 縦並びの、見出し 1 つと中のプロジェクト（children）。グループの見出しは開閉でき、ドラッグで並べ替え、プロジェクトを落とすと入れる。
 * グループが 1 つもないときの「固定」「プロジェクト」は区切りの見出しだけで、入れ物を作らない（前後のプロジェクトの間の線をつなげるため）
 */
export function ProjectSection({
  section,
  children,
  ...group
}: {
  section: NavSection;
  open: boolean;
  onToggle: () => void;
  /** 中のプロジェクトの状態ごとのチャット数（閉じた見出しに出す） */
  counts: StateCounts;
  drag: ProjectDrag;
  slots: SlotReorder;
  /** 見出しの右クリック */
  onMenu: (e: MouseEvent, slot: GroupSlot) => void;
  children: ReactNode;
}) {
  const { head } = section;
  if (head?.kind === "group") return <GroupSection {...group} slot={head.slot} count={section.projects.length} children={children} />;
  return (
    <>
      {head && <div className={head.kind === "pinned" ? "project-section-label pinned" : "project-section-label"}>{head.kind === "pinned" ? "固定" : "プロジェクト"}</div>}
      {children}
    </>
  );
}

function GroupSection({
  slot,
  count,
  open,
  onToggle,
  counts,
  drag,
  slots,
  onMenu,
  children,
}: {
  slot: GroupSlot;
  count: number;
  open: boolean;
  onToggle: () => void;
  counts: StateCounts;
  drag: ProjectDrag;
  slots: SlotReorder;
  onMenu: (e: MouseEvent, slot: GroupSlot) => void;
  children: ReactNode;
}) {
  const drop = drag.slotProps(slot?.id ?? null);
  return (
    <section className={FOLD_PROJECT_GROUP.wrap} aria-label={slotLabel(slot)} {...slots.itemProps(slot)}>
      <FoldHead
        look={FOLD_PROJECT_GROUP}
        icon={Folders}
        open={open}
        onToggle={onToggle}
        label={slotLabel(slot)}
        count={count}
        title="ドラッグでグループを並べ替える（プロジェクトを落とすと、このグループに入れる・右クリックでメニュー）"
        actions={!open && <HeadCounts counts={counts} onOpen={onToggle} className="head-counts-closed" />}
        onClick={(e) => {
          // 名前・矢印・数のボタンの外を押しても開閉する
          if (!(e.target as HTMLElement).closest("button")) onToggle();
        }}
        onContextMenu={(e) => onMenu(e, slot)}
        draggable
        {...slots.handle(slot)}
        {...drop}
      />
      <Collapse open={open}>
        {count > 0 ? (
          children
        ) : (
          <p className="empty-note project-group-empty" {...drop}>
            プロジェクトをここへドラッグすると入ります
          </p>
        )}
      </Collapse>
    </section>
  );
}
