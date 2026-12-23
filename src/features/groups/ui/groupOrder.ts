// グループと「No Chat Group」の並び（全プロジェクトのボードのグループの列・サイドバーで共通。純粋関数）
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";

/**
 * 覚える「No Chat Group」の位置: 前にあるグループの ID（[] はいちばん上）か、"last" = いつもいちばん下（あとから作ったグループも、その上に入る）。
 * 前にあるグループの「数」で覚えると、上のグループを消したときや、いちばん下に置いてグループを作ったときに、動かしていないグループが「No Chat Group」をまたぐ
 */
type UngroupedSpot = readonly number[] | "last";

/** 覚えてある値。null は覚えていない、数は前の形（前にあるグループの数。グループの一覧を読んだときに settleUngroupedSpot が ID に直す） */
export type SavedUngroupedSpot = UngroupedSpot | number | null;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/** 保存した値を読む（読めなければ undefined = 覚えていない） */
export const parseUngroupedSpot = (value: unknown): SavedUngroupedSpot | undefined =>
  value === "last" || isCount(value) || (Array.isArray(value) && value.every(isCount)) ? value : undefined;

/** 前に at 個のグループがある位置を、覚える形にする */
export const spotAt = (groupIds: readonly number[], at: number): UngroupedSpot => (at > 0 && at >= groupIds.length ? "last" : groupIds.slice(0, at));

/**
 * グループの並びの中の「No Chat Group」の位置（前にあるグループの数）。覚えた位置（saved）があれば、覚えたグループのうち、いまもあるものの数か、いちばん下。
 * どこに並んでいるかは見ない: 先の並べ替えが画面に映る前に「No Chat Group」を動かしたときや、DB を控えに戻したあとのように、覚えたグループと並びが合わなくても、
 * 並べ替えだけで前にある数が変わらないように（並びから探すと、覚えていないグループが前に来ただけで、いちばん上へ飛ぶ）。
 * 覚えていなければ、ボードは先頭・リストとサイドバーはいちばん下（list。スイムレーンと同じ）。
 * 覚える位置はボード・リスト・サイドバーで共通（groupsSettings.ungroupedAt）
 */
export function ungroupedPosition(saved: SavedUngroupedSpot, groupIds: readonly number[], list: boolean): number {
  if (saved === null) return list ? groupIds.length : 0;
  if (typeof saved === "number") return Math.min(saved, groupIds.length);
  return saved === "last" ? groupIds.length : groupIds.filter((id) => saved.includes(id)).length;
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
  /** 覚える「No Chat Group」の位置 */
  spot: UngroupedSpot | null;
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
  return { ids: ids.some((id, i) => id !== groupIds[i]) ? ids : null, spot: at === ungroupedAt ? null : spotAt(ids, at) };
}
