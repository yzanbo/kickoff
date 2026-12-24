import { useState } from "react";
import type { Chat } from "@shared/chat/types";
import { useBoard } from "./BoardContext";
import type { BoardViewState } from "./layout";
import { workplaceOf } from "@/foundation/ui/workplace/workplace";
import { useOutdatedWorktrees, useWorktreesOf } from "@/foundation/ui/workplace/worktreesStore";
import { useChatSearch } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";

/** カンバンの絞り込み（アーカイブ（覚えておく）・作業場所・名前の検索） */
export function useKanbanFilters() {
  const { kind, view, patch } = useBoard();
  const { projectName } = useProjects();
  const archive = view.archive;
  const setArchive = (next: BoardViewState["archive"]) => patch({ archive: next });
  // 作業場所（ワークツリー）での絞り込み（"all" はすべて、"" は本体）
  const [worktree, setWorktree] = useState("all");
  const [query, setQuery] = useState("");
  // 全プロジェクトのボードはカードの番号の前にプロジェクトの名前を付けるので、その形（「kickoff 0063」）でも当たるようにする
  const search = useChatSearch(query, kind === "all" ? projectName : undefined);
  return { archive, setArchive, worktree, setWorktree, query, setQuery, search };
}

/** 絞り込みの候補: ワークツリーの作業場所（ブランチ名で出し、フォルダが消えたものは「フォルダなし」と添える） */
export function useWorktreeChoices(chats: Chat[]) {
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
