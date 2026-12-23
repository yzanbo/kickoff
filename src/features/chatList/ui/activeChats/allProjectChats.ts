// 状態ごとの一覧の範囲（どのプロジェクトのチャットを数え、並べるか）。⌘⇧A の「すべて」と、見出しの組の範囲を並べて置く
import { useMemo } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { ActiveScope } from "@shared/chatList/activeChats";
import { useChatsWithChildren } from "@/features/chat/ui";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { paletteSettings } from "@/features/palette/ui";
import { useVisibleProjects } from "@/features/projects/ui";
import { chatsIn, scopeSources, type ScopeSource } from "./scopeChatsModel";

/**
 * ⌘⇧A の一覧の「すべて」と同じプロジェクト（サイドバーの並び → 一覧の切り替えで出しているならアーカイブ済み）。
 * プロジェクトごとにまとめるときの並びにも使う
 */
export function useAllProjects(): Project[] {
  const { visible, archived } = useVisibleProjects();
  const [showArchived] = useSetting(paletteSettings.activeShowArchivedProjects);
  return useMemo(() => (showArchived ? [...visible, ...archived] : visible), [visible, archived, showArchived]);
}

/** ⌘⇧A の一覧の「すべて」と同じプロジェクトのチャット（子チャットも。しまったプロジェクトは一覧の切り替えで出しているときだけ、グループで絞り込んでいれば合うものだけ） */
export function useAllProjectChats(): Chat[] {
  const chats = useChatsWithChildren();
  const projects = useAllProjects();
  return useMemo(() => chatsIn(chats, projects), [chats, projects]);
}

/** 見出しの組の範囲ごとのチャット（scopeSources。子チャットも数える。ノートのチャット・アーカイブしたチャットは入らない = useChatsWithChildren） */
export function useScopeSources(project: Project | null): Record<ActiveScope, ScopeSource | null> {
  const chats = useChatsWithChildren();
  const { visible } = useVisibleProjects();
  return useMemo(() => scopeSources(chats, visible, project), [chats, visible, project]);
}
