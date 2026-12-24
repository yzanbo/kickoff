import { useState } from "react";
import type { Chat } from "@shared/chat/types";
import { useBoard } from "./BoardContext";
import type { BoardViewState } from "./layout";
import { pickWorktree, shownWorktree, type WorktreePicks } from "./worktreeFilter";
import { workplaceOf } from "@/foundation/ui/workplace/workplace";
import { useOutdatedWorktrees, useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { useChatSearch } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";

/** カンバンの絞り込み（アーカイブ（覚えておく）・名前の検索。作業場所は useWorktreeFilter） */
export function useKanbanFilters() {
  const { kind, view, patch } = useBoard();
  const { projectName } = useProjects();
  const archive = view.archive;
  const setArchive = (next: BoardViewState["archive"]) => patch({ archive: next });
  const [query, setQuery] = useState("");
  // 全プロジェクトのボードはカードの番号の前にプロジェクトの名前を付けるので、その形（「kickoff 0063」）でも当たるようにする
  const search = useChatSearch(query, kind === "all" ? projectName : undefined);
  return { archive, setArchive, query, setQuery, search };
}

/** 作業場所（ワークツリー）での絞り込み（ボードごとの選び。候補は読み込んだチャットから作り、候補にない選びは効かせない） */
export function useWorktreeFilter(chats: Chat[]) {
  const { projectId } = useBoard();
  const [picks, setPicks] = useState<WorktreePicks>({});
  const choices = useWorktreeChoices(chats);
  const pick = (value: string) => setPicks((prev) => pickWorktree(prev, projectId, value));
  return { choices, worktree: shownWorktree(picks, projectId, choices), pick };
}

/** 絞り込みの候補: ワークツリーの作業場所（ブランチ名で出し、フォルダが消えたものは「フォルダなし」と添える） */
function useWorktreeChoices(chats: Chat[]) {
  const worktreeChats = chats.filter((r): r is Chat & { worktree_path: string } => r.worktree_path !== null);
  const projectIds = worktreeChats.map((r) => r.project_id);
  const worktreesOf = useWorktreesOf(projectIds);
  const outdated = useOutdatedWorktrees(projectIds);
  return [...new Map(worktreeChats.map((r) => [r.worktree_path, r])).values()]
    .map((r) => {
      const place = workplaceOf(r, worktreesOf(r.project_id), outdated(r.project_id));
      return { path: r.worktree_path, label: place.kind === "missing" ? `${place.name}（フォルダなし）` : place.name };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}
