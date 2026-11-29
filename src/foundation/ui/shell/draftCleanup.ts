// 持ち主のプロジェクトを消したときに、そのプロジェクトの書きかけ（ID ごとの保存）を消す、アプリの根に置く物の作り方
import { useEffect } from "react";
import { onServerEvent } from "@/foundation/ui/api/events";
import { clearStoredIds, type SettingFamily } from "@/foundation/ui/storage";
import type { AppHost } from "./points";

/** 保存の ID がそのプロジェクトのものか（ID は「プロジェクト」か「プロジェクト:…」の形にそろえる） */
export const ownedByProject = (id: string, projectId: number): boolean => id === String(projectId) || id.startsWith(`${projectId}:`);

/**
 * プロジェクトを消したら、families のそのプロジェクトの ID の値を消す物（ids: true は DB を作り直したときに消えるだけなので、溜まらないように）。
 * 保存は全ウィンドウで共有なので、メインのウィンドウだけに置く
 */
export function projectDraftCleanup(id: string, families: readonly SettingFamily<unknown>[]): AppHost {
  function useProjectDraftCleanup() {
    useEffect(
      () =>
        onServerEvent("project_deleted", (e) => {
          for (const family of families) clearStoredIds(family, (key) => ownedByProject(key, e.id));
        }),
      [],
    );
  }
  return { id, windows: "main", useEffect: useProjectDraftCleanup };
}
