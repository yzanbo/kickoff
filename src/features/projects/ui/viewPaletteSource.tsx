// ⌘K の「画面」のピル（名前の仲間）の行: ツールバーのプロジェクト（別ウィンドウはその中身のプロジェクト）の画面（ツールバーと同じ並び。何も打たないときは見出し
// 「このプロジェクトの画面」の下に全部）と、最近開いたものにだけ出す行（ほかのプロジェクトの画面・「全〇〇」の画面。打ったときは出さない:
// ほかのプロジェクトの画面は「全〇〇」で、「全〇〇」は「〜を開く」の操作の行で開く）
import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { useWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import type { PaletteItem } from "@/features/palette/ui";
import { allViewCommandId, availableAllViews } from "./allViews/allViews";
import { ProjectMark } from "./ProjectMark";
import { availableProjectViews, projectViewOf, type ProjectViewDef } from "./projectViews";
import { allViewRecentRef, viewRecentRef } from "./recentRefs";
import { useProjects } from "./stores/projects";
import { openViewFromPalette, useToolBarProject, useToolBarViews, useWindowProject, viewWindowOpener } from "./toolPanel/toolBarViews";
import { toolViewCommandId } from "./toolPanel/toolViewKeys";
import { useToolViewKeys } from "./toolPanel/useToolViewKeys";

const NONE: readonly PaletteItem[] = [];

/** 画面の行（名前は画面の名前・印はツールバーと同じアイコン・右の薄い文はプロジェクト。↵ はツールバーのアイコンと同じ所に開き、開いていても閉じない） */
function viewRow(project: Project, def: ProjectViewDef, extra: Partial<PaletteItem>): PaletteItem {
  const Icon = def.icon;
  return {
    key: `view-${project.id}-${def.id}`,
    label: def.label,
    text: def.label,
    aliases: [...(def.tip === undefined ? [] : [def.tip]), ...(def.words ?? [])],
    hint: project.name,
    hintMark: <ProjectMark project={project} />,
    icon: <Icon size={15} />,
    recent: viewRecentRef(project.id, def.id),
    run: () => openViewFromPalette(project.id, def.id),
    ...extra,
  };
}

export function useViewItems(enabled: boolean): readonly PaletteItem[] {
  // hook の値は受けてから並べる（hook を関数の引数の中で呼ぶと React Compiler が行を覚えず、描くたびに新しい行を返して ⌘K が描き直しを繰り返す）
  const { projects, projectsById } = useProjects();
  const projectId = useWindowProject();
  const mainToolBar = useToolBarProject();
  const place = useWindowPlace();
  const { order, closing, browserTab } = useToolBarViews(projectId);
  const keysOf = useToolViewKeys();
  if (!enabled) return NONE;
  // 押してその画面が開く・閉じるキーだけを出す: ツールバーのあるウィンドウ（本体・ツールパネルの別ウィンドウ）は全部。ほかの別ウィンドウは、
  // 本体に頼んで本体のツールバーのプロジェクトの画面を開くキー（⇧⌘F）だけで、そのプロジェクトの行のときだけ
  const toolBar = !isPopoutWindow() || place?.toolBar === true;
  const keysReach = toolBar || projectId === mainToolBar;
  const project = projectId === undefined ? undefined : projectsById.get(projectId);
  const items: PaletteItem[] = [];
  if (project) {
    for (const [at, id] of order.entries()) {
      const def = projectViewOf(id);
      if (!def) continue;
      // 右のキーは、押すとこの画面が開く・閉じるキーだけ（ツールバーのアイコンの説明と同じ）。「キーを付ける」は toolViews.<画面>
      const keys = keysReach ? keysOf(id, at, closing === id, { toolBar }) : { label: null };
      items.push(viewRow(project, def, { keys: keys.label === null ? null : <kbd aria-hidden>{keys.label}</kbd>, keyCommand: toolViewCommandId(id), openInWindow: viewWindowOpener(project, id, { browserTab }) }));
    }
  }
  // ほかのプロジェクトの画面（キーはこのウィンドウのプロジェクトの画面に効くので出さない。ブラウザのタブは、そのプロジェクトの欄を読まないので移さない）
  for (const other of projects) {
    if (other.id === projectId) continue;
    for (const def of availableProjectViews("toolPanel", isCommonProject(other))) {
      items.push(viewRow(other, def, { recentOnly: true, keys: null, openInWindow: viewWindowOpener(other, def.id) }));
    }
  }
  // 「全〇〇」の画面（キーは「〜を開く」の項目のいまのキー。右の薄い文はプロジェクトの行の「プロジェクト」・操作の行の「操作」と同じく種類）
  for (const view of availableAllViews()) {
    const Icon = view.icon;
    items.push({
      key: `allview-${view.id}`,
      label: view.label,
      text: view.label,
      hint: "画面",
      icon: <Icon size={15} />,
      recent: allViewRecentRef(view.id),
      recentOnly: true,
      keyCommand: allViewCommandId(view.id),
      route: { name: "allView", id: view.id },
    });
  }
  return items;
}
