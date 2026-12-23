// 画面に覚えていたタグの並び順と絞り込みを、タグから作ったプロジェクトのグループへ引き継ぐ（メインのウィンドウだけ。DB の移行からは画面の保存を読めないため）
import { useEffect, useRef } from "react";
import type { ProjectGroup, ProjectGroupLayout } from "@shared/projects/groups";
import { orderTags, UNTAGGED } from "@shared/projects/tags";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { projectGroupsApi } from "@/features/projects/ui/api/projectGroups";
import { storage } from "@/features/projects/ui/storage";
import type { GroupFilterId } from "@/features/projects/ui/groupFilterModel";
import { useProjectGroups } from "./store";

/** 覚えていたタグの並び順でのグループの ID（並べていないものは後ろに日本語の名前順。orderTags は名前順に並べないので先に並べる） */
export function legacyGroupOrder(groups: readonly ProjectGroup[], tagOrder: readonly string[]): number[] {
  const idOf = new Map(groups.map((g) => [g.name, g.id]));
  const names = [...idOf.keys()].sort((a, b) => a.localeCompare(b, "ja"));
  return orderTags(names, tagOrder).flatMap((name) => idOf.get(name) ?? []);
}

/** タグで選んでいた絞り込みを、同じ名前のグループで選んだ形にする（グループにならなかったタグは外す） */
export const legacyGroupFilter = (groups: readonly ProjectGroup[], tagFilter: readonly string[]): GroupFilterId[] =>
  tagFilter.flatMap((tag) => (tag === UNTAGGED ? [null] : groups.filter((g) => g.name === tag).map((g) => g.id)));

/** 引き継ぐ（グループの一覧が届いたあと） */
export function handOver({ groups }: ProjectGroupLayout): void {
  if (groups.length > 0) {
    // 受け取るのは 1 回だけ（済んだかはコアが並びと一緒に覚える）。届かなければ、次の起動でまた送る
    projectGroupsApi("POST /api/project-groups/legacy-order", { body: { order: legacyGroupOrder(groups, readSetting(storage.settings.tagOrder)) } }).catch(() => undefined);
  }
  const tagFilter = readSetting(storage.settings.tagFilter);
  if (tagFilter.length === 0) return;
  // 新しいほうを書いてから前のものを空にする（間で落ちても、次の起動で同じ値を書き直すだけ）
  writeSetting(storage.settings.groupFilter, legacyGroupFilter(groups, tagFilter));
  writeSetting(storage.settings.tagFilter, []);
}

/** グループの一覧が届いたら、1 回だけ引き継ぐ */
export function useLegacyTags(): void {
  const { layout, loaded } = useProjectGroups();
  const done = useRef(false);
  useEffect(() => {
    if (!loaded || done.current) return;
    done.current = true;
    handOver(layout);
  }, [loaded, layout]);
}
