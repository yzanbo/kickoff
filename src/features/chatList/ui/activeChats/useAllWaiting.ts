import { useMemo } from "react";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { waitingChats, useChatStates, useChatsWithChildren } from "@/features/chat/ui";
import { chatStateOf } from "@shared/chat/stateCounts";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { paletteSettings } from "@/features/palette/ui";
import { useVisibleProjects } from "@/features/projects/ui";

/** ボタンの右上に重ねる要対応の数（回答待ち・未読。urgent = 回答待ちがあるか。色を回答待ちのオレンジにする） */
export interface WaitingBadge {
  count: number;
  urgent: boolean;
}

/**
 * ⌘⇧A の一覧の「すべて」と同じプロジェクト（サイドバーの並び → 一覧の切り替えで出しているならアーカイブ済み）。
 * プロジェクトごとにまとめるときの並びにも使う
 */
export function useAllProjects(): Project[] {
  const { visible, archived } = useVisibleProjects();
  const [showArchived] = useSetting(paletteSettings.activeShowArchivedProjects);
  return useMemo(() => (showArchived ? [...visible, ...archived] : visible), [visible, archived, showArchived]);
}

/**
 * ⌘⇧A の一覧の「すべて」と同じプロジェクトのチャット（子チャットも。しまったプロジェクトは一覧の切り替えで出しているときだけ、タグで絞り込んでいれば合うものだけ）。
 * 要対応の数（useAllWaiting）と、プロジェクトの見出しの「すべてのプロジェクトの状態ごとのチャット」（AllStateChats）で同じ範囲にする
 */
export function useAllProjectChats(): Chat[] {
  const chats = useChatsWithChildren();
  const projects = useAllProjects();
  return useMemo(() => {
    const allowed = new Set(projects.map((p) => p.id));
    return chats.filter((chat) => allowed.has(chat.project_id));
  }, [chats, projects]);
}

/**
 * すべてのプロジェクトの要対応（回答待ち・未読。サイドバーの「要対応」と同じ数え方。子チャットも数える）の数。
 * 数えるプロジェクトは ⌘⇧A の一覧の「すべて」と同じ（useAllProjectChats）。一覧を開いたときと同じ数になるようにする
 */
export function useAllWaiting(): WaitingBadge {
  const { pending } = useChatStates();
  const chats = useAllProjectChats();
  return useMemo(() => {
    const waiting = waitingChats(chats, pending);
    return { count: waiting.length, urgent: waiting.some((chat) => chatStateOf(chat, pending) === "needs_input") };
  }, [chats, pending]);
}
