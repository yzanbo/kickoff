import "./ProjectList.css";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import type { Project } from "@shared/projects/types";
import { PageVisible } from "@/foundation/ui/hooks/pageVisible";
import { cx } from "@/foundation/ui/lib/cx";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { NO_CHATS, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { cornerCounts, stateCounts } from "@shared/chat/stateCounts";
import { NO_GROUPS } from "@/features/groups/ui";
import { useProjectGroupMenu } from "@/features/projects/ui";
import { ProjectListHead } from "./ProjectListHead";
import type { ProjectNavController } from "./useProjectNav";
import { WorkspaceDots } from "./WorkspaceDots";
import { WorkspacePage } from "./WorkspacePage";
import { ProjectSection } from "./ProjectSection";
import { dotBreaks, sectionKey } from "./navSectionsModel";
import type { NavLayout } from "./navLayoutModel";

/**
 * プロジェクトの一覧（layout で出し分ける）:
 * - 縦並び（stack）: 見出しの行・すべてのプロジェクトをまたぐ検索欄・プロジェクトのカードの列（先頭に共通、そのあとグループの見出しごと）・下の「新しいプロジェクト」
 * - スライド: 1 ページ = 1 プロジェクトのチャット一覧で、スワイプ・丸・ショートカットで切り替える。横スライドは丸を下に並べて横にスワイプ、
 *   縦スライド（rail）は丸を左に縦に並べて縦にスワイプする（どちらも丸の列の先頭に共通）
 * archivedHead（しまったプロジェクトの見出し。縦並びだけ）・waitingEmpty（要対応がないとき）・topInbox（要対応を上にまとめるとき）・selectionBar は ProjectNav が作る。
 * 閉じたプロジェクトも開いて見せるか・全体の検索に合うものがない知らせを出すかは、出し分けの結果（shape）が決める
 */
export function ProjectList({
  nav,
  shape,
  chats,
  groups,
  onNewProject,
  archivedHead,
  waitingEmpty,
  topInbox,
  selectionBar,
}: {
  nav: ProjectNavController;
  shape: Extract<NavLayout, { kind: "projects" }>;
  chats: Record<number, Chat[]>;
  groups: Record<number, ChatGroup[]>;
  onNewProject: () => void;
  archivedHead: ReactNode;
  waitingEmpty: ReactNode;
  topInbox: ReactNode;
  selectionBar: ReactNode;
}) {
  const { ordered, index, isArchived, sections, groupFolds, drag, slots, collapsedMap, allSearch, compact, compactProjects, projectMenu, pending } = nav;
  const groupMenu = useProjectGroupMenu();
  const stack = nav.layout === "stack";
  const rail = nav.layout === "rail";
  // 丸の角の状態ごとの数は、子チャットも数える（見出しの数・要対応と同じ）
  const counted = useChatsWithChildrenByProject();
  if (stack) {
    const card = (p: Project) => (
      <div key={p.id} className="stack-item" {...drag.projectProps(p.id, "y")}>
        <WorkspacePage
          project={p}
          chats={chats[p.id] ?? NO_CHATS}
          groups={groups[p.id] ?? NO_GROUPS}
          hidden={false}
          collapsed={!shape.forceOpen && collapsedMap.get(p.id)}
          onCollapsedChange={collapsedMap.set}
          searchAll={allSearch.keyword}
          headDrag={drag.handle(p.id)}
        />
      </div>
    );
    return (
      <div className={cx("workspaces", compact && "compact", compactProjects && "compact-projects")}>
        <ProjectListHead nav={nav} />
        <div className="search-all">
          <SearchField value={nav.searchAll} onChange={nav.setSearchAll} placeholder="すべてのプロジェクトのチャットを検索" label="すべてのプロジェクトのチャットを検索" />
        </div>
        <div className="workspace-stack">
          {topInbox}
          {sections.common.map(card)}
          {sections.sections.map((section) => (
            <ProjectSection
              key={sectionKey(section.head)}
              section={section}
              open={groupFolds.isOpen(section)}
              onToggle={() => groupFolds.toggle(section)}
              counts={stateCounts(section.projects.flatMap((p) => counted[p.id] ?? NO_CHATS), pending)}
              drag={drag}
              slots={slots}
              onMenu={groupMenu.open}
            >
              {section.projects.map(card)}
            </ProjectSection>
          ))}
          {/* しまったプロジェクトのまとまりの見出し（押して開閉する。初めは閉じている）と、出しているしまったもの */}
          {archivedHead}
          {sections.archived.map(card)}
          {waitingEmpty}
          {shape.searchEmpty && <p className="empty-note chat-search-empty search-all-empty">「{allSearch.keyword}」に一致するチャットはありません</p>}
        </div>
        {selectionBar}
        {groupMenu.element}
        <div className="workspace-switcher stack">
          <button className="sidebar-new" onClick={onNewProject}>
            <Plus size={14} /> 新しいプロジェクト
          </button>
        </div>
      </div>
    );
  }
  const { viewportRef, trackRef, ...swipe } = nav.swipe;
  const switcher = (
    <div className="workspace-switcher" {...swipe.stripHandlers}>
      <WorkspaceDots
        axis={rail ? "y" : "x"}
        projects={ordered}
        index={index}
        countsOf={(id) => cornerCounts(counted[id] ?? NO_CHATS, pending)}
        isArchived={isArchived}
        breaks={dotBreaks(sections)}
        drag={drag}
        onGo={nav.go}
        onMenu={projectMenu.open}
        onNewProject={onNewProject}
      />
    </div>
  );
  return (
    <div className={cx("workspaces", rail && "rail", compact && "compact", compactProjects && "compact-projects")}>
      <ProjectListHead nav={nav} />
      {topInbox && <div className="waiting-inbox-slot">{topInbox}</div>}
      <div className="workspace-body">
        {rail && switcher}
        <div className="workspace-viewport" ref={viewportRef} {...swipe.handlers}>
          {waitingEmpty}
          <div className="workspace-track" ref={trackRef}>
            {ordered.map((p, i) => (
              <PageVisible key={p.id} visible={i === index}>
                <WorkspacePage
                  project={p}
                  chats={chats[p.id] ?? NO_CHATS}
                  groups={groups[p.id] ?? NO_GROUPS}
                  hidden={i !== index}
                  groupShown
                  collapsed={!shape.forceOpen && collapsedMap.get(p.id)}
                  onCollapsedChange={collapsedMap.set}
                />
              </PageVisible>
            ))}
          </div>
        </div>
      </div>
      {selectionBar}
      {!rail && switcher}
      {projectMenu.element}
    </div>
  );
}
