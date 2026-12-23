// まとまりの並び（純粋）: チャットをまとまりに分ける決まり（chatListOptions）と、分けたまとまりを画面に並ぶ順に並べ直す決まり（arrangeBuckets）。
// サイドバーの描く行（ページの行の表）と、サイドバーの並びを写す所（行の並べ替えで保存する並び・下書きの置き場・タブの列。useChatOrder）は、
// どちらもこの決まりを、入れるチャット（絞り込むか）と No Chat Group の置き場所だけを替えて使う（No Chat Group の置き方 splitAtUngrouped を呼ぶのはここだけ）
import { splitAtUngrouped } from "@/features/groups/ui";
import { flattenBucketChats, type BucketBy, type BucketHead, type BucketOptions, type ChatBucket } from "./buckets";
import type { ChatGrouping } from "./chatGrouping";
import type { ChatOrder } from "./chatLayout";
import { bucketScopes, byManual } from "./manualOrder";

/**
 * サイドバー・パネルのタブ（一覧のペイン）で同じ分け方: 中の階層はまとめ方（グループ・作業場所）の中を、状態順なら状態ごとに分ける
 * （まとめない × 最近動いた順・手動は分けない）。まとまりの中は手動ならドラッグで並べた順（byManual。ほかは最後に動いた順 = bucketChats の既定）。
 * まとめないときは固定・アーカイブ済みを 1 つのまとまりに、まとめるときはまとまりごとの先頭・いちばん下に入れる
 */
export function chatListOptions(grouping: ChatGrouping, order: ChatOrder): { by: BucketBy[] } & Pick<BucketOptions, "pinned" | "archived" | "sort"> {
  return {
    by: [...(grouping === "none" ? [] : [grouping]), ...(order === "status" ? (["status"] as const) : [])],
    pinned: grouping === "none" ? true : "nested",
    archived: grouping === "none" ? "tail" : "perBucket",
    sort: order === "manual" ? byManual : undefined,
  };
}

/** No Chat Group の置き場所（サイドバーの描く行だけが渡す。写す所は渡さないので、No Chat Group はいつもグループのいちばん下） */
export interface UngroupedPlace {
  /** グループの並びの中の位置（前にあるグループの数）。保存の値をそのまま渡さず、groups の ungroupedPosition で解いた値（-1 のままだといちばん上になる） */
  at: number;
  /** プロジェクトのすべてのグループの ID（並び順。絞り込みで出していないグループも。位置をこの並びの中で数えるので、絞り込んでも No Chat Group は動かない） */
  groupIds: readonly number[];
}

/**
 * まとまり分けの結果（いちばん外の階層）を、画面に並ぶ順にする: 固定 → No Chat Group より前のグループ → No Chat Group → 後ろのグループ → アーカイブ済み。
 * place を省いたとき・グループで分けていない（No Chat Group のまとまりがない）とき・プロジェクトにグループがないときは、まとまり分けの並びのまま
 * （No Chat Group はグループのいちばん下）で、渡した配列をそのまま返す（描き直しのたびに並びが新しくならないように）
 */
export function arrangeBuckets<B extends BucketHead>(buckets: readonly B[], place?: UngroupedPlace): readonly B[] {
  const ungrouped = buckets.find((b) => b.kind === "ungrouped");
  if (!place || !ungrouped || place.groupIds.length === 0) return buckets;
  const groups = buckets.filter((b) => b.kind === "group");
  const { before, after } = splitAtUngrouped(groups, (b) => b.group?.id ?? -1, place.groupIds, place.at);
  const rest = buckets.filter((b) => b.kind !== "pinned" && b.kind !== "group" && b.kind !== "ungrouped");
  return [...buckets.filter((b) => b.kind === "pinned"), ...before, ungrouped, ...after, ...rest];
}

/** 写す所の並び（useChatOrder） */
export interface ChatListOrder {
  /** 画面に並ぶ順のチャットの ID */
  ids: readonly number[];
  /** チャットの ID → 何番目か */
  index: ReadonlyMap<number, number>;
  /** チャットの ID → 並べ替えられる範囲（いちばん外のまとまり。bucketScopes） */
  scope: ReadonlyMap<number, string>;
}

/**
 * 並べ直したまとまりの並びから、チャットの平らな並び（中の階層の順。まとまりのアーカイブ済みはその後ろ）と並べ替えの範囲を作る。
 * acrossProjects: 全プロジェクトで分けた（いちばん外がプロジェクトの）ときは、プロジェクトの中のまとまりを範囲にする（中の階層がなければプロジェクト）
 */
export function chatListOrder(buckets: readonly ChatBucket[], acrossProjects: boolean): ChatListOrder {
  const ids = flattenBucketChats(buckets).map((c) => c.id);
  const scope = bucketScopes(acrossProjects ? buckets.flatMap((b) => b.children ?? [b]) : buckets);
  return { ids, index: new Map(ids.map((id, i) => [id, i])), scope };
}
