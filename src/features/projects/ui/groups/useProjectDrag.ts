import { useEffect, useRef, useState, type DragEvent } from "react";
import { errorMessage } from "@shared/foundation/errors";
import { slotLabel, splitByGroup } from "@shared/projects/groups";
import { isUserProject } from "@shared/projects/kinds";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { alert } from "@/foundation/ui/kit/ask";
import { dragAttrs } from "@/foundation/ui/kit/drag/dragAttrs";
import { sideByHalf } from "@/foundation/ui/kit/drag/useReorder";
import { startDragGhost, type DragGhost } from "@/foundation/ui/kit/dragGhost";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { changeProject } from "@/features/projects/ui/projectOrder";
import { storage } from "@/features/projects/ui/storage";
import { useVisibleProjects } from "@/features/projects/ui/useVisibleProjects";
import { PROJECT_DRAG_TYPE } from "./dragTypes";
import { projectDropPlan, type ProjectDropOver, type ProjectDropPlan } from "./projectDropPlan";
import { useProjectGroups } from "./store";

const sameOver = (a: ProjectDropOver | null, b: ProjectDropOver | null) =>
  a === b || (a?.kind === "project" && b?.kind === "project" ? a.id === b.id && a.side === b.side : a?.kind === "slot" && b?.kind === "slot" && a.groupId === b.groupId);

/**
 * プロジェクトのドラッグ（サイドバーの縦並びのカード・スライドの丸・全プロジェクトのボードのレーンで共通。行き先の決まりは projectDropPlan）。
 * プロジェクトの間へ落とすと所属と並びを変えて手動の並びに切り替え、グループの見出しへ落とすと所属だけを変える。
 * 絞り込みで隠れたものも含む並び全体の中で動かす（隠れたものの位置を崩さない）。しまったもの・共通はつかめず、落とす先にもならない。
 * グループの一覧が届くまでは、どれもつかめない（所属が分からず、並べ替えるとグループから外してしまうため）。shownIds は画面に出しているプロジェクト。
 * useReorder を使わないのは、乗っている物と線を出す物が違うことがあり（固定の境で寄せる）、落とす先に見出しもあるため
 */
export function useProjectDrag(shownIds: readonly number[]) {
  const { active } = useVisibleProjects();
  const { layout, loaded } = useProjectGroups();
  const [order, setOrder] = useSetting(storage.settings.listOrder);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<ProjectDropOver | null>(null);
  const ghost = useRef<DragGhost | null>(null);
  const sections = splitByGroup(active.filter(isUserProject), layout);
  const can = (id: number) => loaded && sections.some((s) => s.projects.some((p) => p.id === id));
  const planFor = (at: ProjectDropOver): ProjectDropPlan | null => (dragging === null ? null : projectDropPlan(sections, dragging, at, (id) => shownIds.includes(id)));
  const plan = over && planFor(over);

  // 落とすと入るグループの名前を、つかんだ物の写しに添える（スライドの丸には見出しがなく、どのグループの所かが分からないため）
  const into = plan && layout.groups.length > 0 ? slotLabel(layout.groups.find((g) => g.id === plan.groupId) ?? null) : null;
  useEffect(() => ghost.current?.note(into), [into]);

  const end = () => {
    setDragging(null);
    setOver(null);
    ghost.current = null;
  };
  const run = (id: number, next: ProjectDropPlan) => {
    if (next.kind === "into") return changeProject(id, { group_id: next.groupId });
    // 並びが届いてから手動に切り替える（先に切り替えると、前の手動の並びが一瞬見える）
    projectsApi.reorderProjects({ ids: next.ids, moved: { id, group_id: next.groupId } }).then(
      () => {
        if (order !== "manual") setOrder("manual");
      },
      (e: unknown) => alert("並べ替えられませんでした", errorMessage(e)),
    );
  };
  const isMine = (e: DragEvent) => e.dataTransfer.types.includes(PROJECT_DRAG_TYPE);
  /** 落とす先の受け方（at は、いまの位置で乗っている所） */
  const handlers = (at: (e: DragEvent) => ProjectDropOver) => ({
    onDragOver: (e: DragEvent) => {
      if (!isMine(e)) return;
      const next = at(e);
      if (!sameOver(over, next)) setOver(next);
      if (!planFor(next)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDragLeave: (e: DragEvent) => {
      if (isMine(e) && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
    },
    onDrop: (e: DragEvent) => {
      if (!isMine(e)) return;
      const next = planFor(at(e));
      if (next && dragging !== null) {
        e.preventDefault();
        run(dragging, next);
      }
      end();
    },
  });
  /** 前後を決める行（開いた中身も含む物では、中の見出しの行 data-drop-row。それより下は「後ろ」になる） */
  const rowOf = (el: Element) => el.querySelector("[data-drop-row]") ?? el;

  return {
    /** つかむ所に付ける（並べ替えられないものは undefined） */
    handle: (id: number) =>
      can(id)
        ? {
            onDragStart: (e: DragEvent) => {
              e.dataTransfer.setData(PROJECT_DRAG_TYPE, String(id));
              e.dataTransfer.effectAllowed = "move";
              ghost.current = startDragGhost(e, { after: () => (ensureAllRows(), setDragging(id)) });
            },
            onDragEnd: end,
          }
        : undefined,
    /** プロジェクトの物に付ける（入る位置の線・薄く・落とす先。along は物の並ぶ向き） */
    projectProps: (id: number, along: "x" | "y") =>
      can(id)
        ? {
            ...dragAttrs(plan?.kind === "place" && plan.line.id === id && plan.line.side, { source: dragging === id, axis: along }),
            ...handlers((e) => ({ kind: "project", id, side: sideByHalf(e, rowOf(e.currentTarget), along) })),
          }
        : {},
    /** グループの見出しに付ける（null は No Project Group。落とすと入る枠・落とす先） */
    slotProps: (groupId: number | null) => ({
      ...dragAttrs(plan?.kind === "into" && plan.groupId === groupId && "into"),
      ...handlers(() => ({ kind: "slot", groupId })),
    }),
  };
}

export type ProjectDrag = ReturnType<typeof useProjectDrag>;
