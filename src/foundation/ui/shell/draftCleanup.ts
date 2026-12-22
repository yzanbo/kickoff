// コアの知らせで書きかけ（ID ごとの保存）を片付ける、アプリの根に置く物の作り方（持ち主のプロジェクト・チャットを消した・ワークツリーが変わったなど）
import { useEffect } from "react";
import { onServerEvent, type ServerEvent, type ServerEventType } from "@/foundation/ui/api/events";
import { clearStoredIds, storedIds, type SettingFamily } from "@/foundation/ui/storage";
import { hasWorktreeKeys, isGoneWorktreeKey } from "@/foundation/ui/workplace/worktreeKeys";
import { worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import type { AppHost } from "./points";

/** 保存の ID がそのプロジェクトのものか（ID は「プロジェクト」か「プロジェクト:…」の形にそろえる） */
export const ownedByProject = (id: string, projectId: number): boolean => id === String(projectId) || id.startsWith(`${projectId}:`);

/** コアの知らせ type が届いたら handle で保存（書きかけなど）を片付け・付け替える物（保存は全ウィンドウで共有なので、メインのウィンドウだけに置く） */
export function onMainServerEvent<E extends ServerEventType>(id: string, type: E, handle: (event: ServerEvent<E>) => void): AppHost {
  function useMainServerEvent() {
    useEffect(() => onServerEvent(type, handle), []);
  }
  return { id, windows: "main", useEffect: useMainServerEvent };
}

/** プロジェクトを消したら、families のそのプロジェクトの ID の値を消す物（ids: true は DB を作り直したときに消えるだけなので、溜まらないように） */
export const projectDraftCleanup = (id: string, families: readonly SettingFamily<unknown>[]): AppHost =>
  onMainServerEvent(id, "project_deleted", (e) => {
    for (const family of families) clearStoredIds(family, (key) => ownedByProject(key, e.id));
  });

/**
 * ワークツリーが変わった知らせ（作った・消した・ブランチを替えた）で、family の、もうないワークツリーの ID の値を消す物（ID は worktreeKeys.ts の形）。
 * そのプロジェクトのワークツリーの値がなければ一覧を聞かない。一覧を読めなければ消さない（ないと言い切れないため）
 */
export const worktreeDraftCleanup = (id: string, family: SettingFamily<unknown>): AppHost =>
  onMainServerEvent(id, "worktrees_changed", ({ project_id: projectId }) => {
    if (!hasWorktreeKeys(storedIds(family), projectId)) return;
    void worktreeSource()
      .list(projectId)
      .then((list) => {
        const paths = new Set(list.map((w) => w.path));
        clearStoredIds(family, (key) => isGoneWorktreeKey(key, projectId, paths));
      })
      .catch(() => undefined);
  });
