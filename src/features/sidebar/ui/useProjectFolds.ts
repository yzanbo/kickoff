import { useCallback } from "react";
import type { Project } from "@shared/projects/types";
import { foldAll, useFolds } from "@/foundation/ui/hooks/useFold";
import { projectKey } from "@/features/chatList/ui";
import { foldTargets } from "./projectListModel";

/**
 * プロジェクトのチャット一覧の開閉（プロジェクトのまとまりのキーで覚える）と、見出しの行の「すべて閉じる / 開く」。
 * 読むのは描くページ（共通だけのときは、並びから外れた共通も）
 */
export function useProjectFolds(projects: readonly Project[], visible: readonly Project[], ordered: readonly Project[]) {
  const projectFolds = useFolds(
    "sidebar",
    foldTargets(projects, visible, ordered).map((p) => projectKey(p.id)),
  );
  // set は参照が変わらない（memo したページに渡す）
  const { set: setProjectOpen } = projectFolds;
  const setCollapsed = useCallback((id: number, collapsed: boolean) => setProjectOpen(projectKey(id), !collapsed), [setProjectOpen]);
  const collapsedMap = { get: (id: number) => !projectFolds.isOpen(projectKey(id)), set: setCollapsed };
  // プロジェクトと、その中のまとまりをすべて閉じる・開く（縦並び・横スライドのどちらでも、見出しの行から）
  const allCollapsed = ordered.every((p) => collapsedMap.get(p.id));
  const setAllCollapsed = (on: boolean) => foldAll("sidebar", on);
  return { collapsedMap, fold: { allCollapsed, set: setAllCollapsed } };
}
