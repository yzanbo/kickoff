// グループと「No Chat Group」の並び（全プロジェクトのボードのグループの列・サイドバーで共通。純粋関数）
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";

/**
 * グループの並びの中の「No Chat Group」の位置（前にあるグループの数）。覚えた位置（saved。-1 なら覚えていない）があればそれを、
 * グループの数より後ろならいちばん下にする。覚えていなければ、ボードは先頭・リストとサイドバーはいちばん下（list。スイムレーンと同じ）。
 * 覚える位置はボード・リスト・サイドバーで共通（groupsSettings.ungroupedAt）
 */
export function ungroupedPosition(saved: number, groupCount: number, list: boolean): number {
  if (saved < 0) return list ? groupCount : 0;
  return Math.min(saved, groupCount);
}

/** まとまり（自分で作ったグループ → グループなしの順）を、「No Chat Group」を at の位置に入れた並びにする（グループどうしの順は変えない） */
export function orderGroupBuckets<B extends { kind: string }>(buckets: readonly B[], at: number): B[] {
  const groups = buckets.filter((b) => b.kind === "group");
  const ungrouped = buckets.filter((b) => b.kind === "ungrouped");
  const pos = Math.min(Math.max(at, 0), groups.length);
  return [...groups.slice(0, pos), ...ungrouped, ...groups.slice(pos)];
}

/**
 * 出しているグループ（shown。絞り込みで一部だけのこともある）を、「No Chat Group」より前と後ろに分ける（サイドバー）。
 * at はすべてのグループの並び（allIds）の中の位置なので、出していないグループがあっても、もとの並びの中の位置で分ける
 */
export function splitAtUngrouped<G>(shown: readonly G[], idOf: (g: G) => number, allIds: readonly number[], at: number): { before: G[]; after: G[] } {
  const before: G[] = [];
  const after: G[] = [];
  for (const g of shown) {
    const index = allIds.indexOf(idOf(g));
    (index >= 0 && index < at ? before : after).push(g);
  }
  return { before, after };
}

/** 全プロジェクトのボードのグループの列・サイドバーで、並べ替えの並びの中の「No Chat Group」の ID（グループの ID は 1 から） */
export const UNGROUPED_SORT_ID = 0;

/** 動かした結果。変わらない方は null */
export interface GroupMove {
  /** グループの並び（「No Chat Group」は入れない） */
  ids: number[] | null;
  /** 「No Chat Group」の位置（前にあるグループの数） */
  ungroupedAt: number | null;
}

/** 「No Chat Group」を入れた、並べ替えの並び（ID は UNGROUPED_SORT_ID。ungroupedAt は前にあるグループの数） */
export function groupSortKeys(groupIds: readonly number[], ungroupedAt: number): number[] {
  const at = Math.min(Math.max(ungroupedAt, 0), groupIds.length);
  return [...groupIds.slice(0, at), UNGROUPED_SORT_ID, ...groupIds.slice(at)];
}

/** from を to の前・後ろへ動かした結果（どちらも groupSortKeys の並びの ID）。どちらも変わらなければ null */
export function moveGroup(groupIds: readonly number[], ungroupedAt: number, from: number, to: number, side: DropSide): GroupMove | null {
  const next = moveInList(groupSortKeys(groupIds, ungroupedAt), from, to, side);
  if (!next) return null;
  const ids = next.filter((id) => id !== UNGROUPED_SORT_ID);
  const at = next.indexOf(UNGROUPED_SORT_ID);
  return { ids: ids.some((id, i) => id !== groupIds[i]) ? ids : null, ungroupedAt: at === ungroupedAt ? null : at };
}
