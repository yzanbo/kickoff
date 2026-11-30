// コアの知らせで書きかけ（ID ごとの保存）を片付ける、アプリの根に置く物の作り方（持ち主のプロジェクト・チャットを消した・ワークツリーが変わったなど）
import { useEffect } from "react";
import { onServerEvent, type ServerEvent, type ServerEventType } from "@/foundation/ui/api/events";
import { clearStoredIds, type SettingFamily } from "@/foundation/ui/storage";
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
