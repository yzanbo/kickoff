import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { isCommonProjectIn } from "@shared/projects/kinds";
import { currentProjects, currentProjectsIndex, useProjects, useProjectsValue } from "@/features/projects/ui/stores/projects";
import { currentGroupLayout, useProjectGroups } from "./groups/store";
import { fallbackTargetOf } from "./projectTargets";

/** サイドバーで最後に選んでいたプロジェクト（⌘N の新しいチャットの作成先にも使う。まだなければ undefined） */
export function loadCurrentProject(): number | undefined {
  return readSetting(storage.settings.currentProject) || undefined;
}

/** サイドバーで最後に選んでいたプロジェクト（loadCurrentProject と同じ値。ほかのウィンドウで選び直しても描き直す） */
export function useSavedCurrentProject(): number | undefined {
  return useSetting(storage.settings.currentProject)[0] || undefined;
}

/**
 * URL にプロジェクトがない画面（全プロジェクト）で使うプロジェクト: サイドバーで最後に選んでいたもの（共通も。もうなければ利用者のプロジェクトの先頭、
 * 1 つもなければ共通。共通も使えなければ undefined。決め方は fallbackTargetOf）。
 * ⌘N・全プロジェクトのボードの「新規」の作成先と、全プロジェクトの画面のツールパネルの持ち主（サイドバーで選び直すと描き直す）
 */
export function useFallbackProject(): number | undefined {
  return fallbackTargetOf(useSavedCurrentProject(), useProjects(), useProjectGroups().layout);
}

/**
 * いま見ている画面のプロジェクト（URL のプロジェクト。もうないとわかったもの・URL にないときは useFallbackProject と同じ決め方）。
 * React の外から（コマンドの ⌘⇧F）読む
 */
export function projectInView(routeProjectId: number | null): number | undefined {
  const index = currentProjectsIndex();
  if (routeProjectId !== null && !index.missing(routeProjectId)) return routeProjectId;
  return fallbackTargetOf(loadCurrentProject(), index, currentGroupLayout());
}

export function saveCurrentProject(id: number) {
  writeSetting(storage.settings.currentProject, id);
}

/**
 * URL のプロジェクト（routeProjectId）。もうないとわかったもの（消した・URL の番号が違う）は、ないものとする
 * （ツールパネル・下のパネル・ステータスバーに出さず、そのプロジェクトのワークツリー・グループなどを読みに行かない）
 */
export function useExistingProject(id: number | null): number | undefined {
  const { missing } = useProjects();
  return id === null || missing(id) ? undefined : id;
}

/** 共通のプロジェクトか（部品の外から。一覧が届く前は違うものとみなす） */
export const isCommonProjectId = (id: number): boolean => isCommonProjectIn(currentProjects(), id);

/** 共通のプロジェクトか（印を吹き出しに、色を灰色に、出す画面・設定の節を絞る。一覧が届く前は違うものとして描く） */
export function useIsCommonProject(id: number): boolean {
  return useProjectsValue(() => isCommonProjectId(id));
}
