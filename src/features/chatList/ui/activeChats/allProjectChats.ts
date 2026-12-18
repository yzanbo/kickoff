// 状態ごとの一覧の範囲（どのプロジェクトのチャットを数え、並べるか）。⌘⇧A の「すべて」と、見出しの組の範囲を並べて置く
import { useMemo } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ActiveScope } from "@shared/chatList/activeChats";
import { NO_CHATS, useChatsWithChildren, useChatsWithChildrenByProject } from "@/features/chat/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { paletteSettings } from "@/features/palette/ui";
import { useVisibleProjects } from "@/features/projects/ui";

/**
 * ⌘⇧A の一覧の「すべて」と同じプロジェクト（サイドバーの並び → 一覧の切り替えで出しているならアーカイブ済み）。
 * プロジェクトごとにまとめるときの並びにも使う
 */
export function useAllProjects(): Project[] {
  const { visible, archived } = useVisibleProjects();
  const [showArchived] = useSetting(paletteSettings.activeShowArchivedProjects);
  return useMemo(() => (showArchived ? [...visible, ...archived] : visible), [visible, archived, showArchived]);
}

/** ⌘⇧A の一覧の「すべて」と同じプロジェクトのチャット（子チャットも。しまったプロジェクトは一覧の切り替えで出しているときだけ、タグで絞り込んでいれば合うものだけ） */
export function useAllProjectChats(): Chat[] {
  const chats = useChatsWithChildren();
  const projects = useAllProjects();
  return useMemo(() => chatsIn(chats, projects), [chats, projects]);
}

/** 見出しの組の 1 つの範囲: 数えて並べるチャットと、プロジェクトの並び（プロジェクト別・タスク別のまとまりの順。activeChatsView に渡す） */
export interface ScopeSource {
  chats: readonly Chat[];
  projects: readonly Project[];
}

/**
 * 見出しの組の範囲（子チャットも数える。ノートのチャット・アーカイブしたチャットは入らない = useChatsWithChildren）。
 * all = サイドバーに出ているプロジェクト（しまったものは除き、タグで絞り込んでいれば合うものだけ。全プロジェクトのカンバンと同じ）に、
 * いま開いているプロジェクト（しまったもの・タグに合わないものでも）を末尾に足したもの。⌘⇧A の「すべて」（useAllProjectChats）とは、
 * しまったプロジェクトの切り替えが ⌘⇧A だけの明示の操作なので、そろえない。
 * project = 開いているプロジェクトだけ（全プロジェクトの画面では null）
 */
export function useScopeSources(project: Project | null): Record<ActiveScope, ScopeSource | null> {
  const chats = useChatsWithChildren();
  const byProject = useChatsWithChildrenByProject();
  const { visible } = useVisibleProjects();
  const all = useMemo(() => {
    const projects = !project || visible.some((p) => p.id === project.id) ? visible : [...visible, project];
    return { chats: chatsIn(chats, projects), projects };
  }, [chats, visible, project]);
  const own = project ? (byProject[project.id] ?? NO_CHATS) : null;
  const projectSource = useMemo(() => (project && own ? { chats: own, projects: [project] } : null), [project, own]);
  return { all, project: projectSource };
}

/** 並びのプロジェクトのチャットだけ */
function chatsIn(chats: readonly Chat[], projects: readonly Pick<Project, "id">[]): Chat[] {
  const allowed = new Set(projects.map((p) => p.id));
  return chats.filter((chat) => allowed.has(chat.project_id));
}
