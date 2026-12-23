import { useEffect, useEffectEvent, useRef } from "react";
import type { Project } from "@shared/projects/types";
import { currentProjectsIndex, useProjectGroups } from "@/features/projects/ui";
import { setFold, useFolds } from "@/foundation/ui/hooks/useFold";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { href, reopened, routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { GROUP_FOLD_PLACE, groupToOpen, sectionFold, type NavSection, type NavSections } from "./navSectionsModel";

/**
 * 縦並びのグループの見出しの開閉。覚える場所はプロジェクトから下と分ける（「すべて閉じる / 開く」はグループを変えない）。
 * forceOpen（検索・要対応だけ × プロジェクト別）の間は、覚えた値を変えずに開いて見せる
 */
export function useGroupFolds(nav: NavSections, forceOpen: boolean) {
  const rules = nav.sections.map((s) => sectionFold(s.head));
  const folds = useFolds(GROUP_FOLD_PLACE, rules.flatMap((r) => (r.kind === "fold" ? [r.key] : [])));
  const isOpen = (section: NavSection) => folds.openOf(sectionFold(section.head), forceOpen);
  return {
    isOpen,
    /** 見えている開閉を逆にする（開いて見せている間に押すと、検索・絞り込みをやめたときに閉じている） */
    toggle: (section: NavSection) => {
      const rule = sectionFold(section.head);
      if (rule.kind === "fold") folds.set(rule.key, !isOpen(section));
    },
  };
}

/**
 * 閉じたグループの中のプロジェクトへ移ったら、そのグループを開いて見せる: 返す関数（利用者がサイドバーで選んだとき）と、開いている画面が変わったとき・同じチャットを開き直したとき（URL は変わらず reopened で届く）。
 * 選んでいるプロジェクトが変わったことには結び付けない（起動・一覧が届いたときにも変わり、同じプロジェクトの別のチャットを開いたときは変わらないため）。
 * 初めの画面と、グループの一覧が届く前の移動では開かない。別ウィンドウの画面はメインのウィンドウの写しなので見ない。
 * どのグループを開くかは groupToOpen
 */
export function useOpenGroupOnVisit(route: Route, stack: boolean): (project: Project) => void {
  const { layout, loaded } = useProjectGroups();
  const open = (project: Project | undefined) => {
    const key = groupToOpen(project, { stack, loaded, layout });
    if (key !== null) setFold(GROUP_FOLD_PLACE, key, true);
  };
  const openAt = (at: Route) => {
    if (!isPopoutWindow()) open(currentProjectsIndex().projectsById.get(routeProjectId(at) ?? 0));
  };
  const screen = href(route);
  const seen = useRef(screen);
  useEffect(() => {
    if (seen.current === screen) return;
    seen.current = screen;
    openAt(route);
  });
  const onReopen = useEffectEvent(openAt);
  useEffect(() => reopened.subscribe((at) => onReopen(at)), []);
  return open;
}
