import type { Chat } from "@shared/chat/types";
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";
import type { ChatBucket } from "./buckets";

/**
 * チャットの手動の並び（サイドバーの並び順「手動」。Chat.position）。
 * プロジェクトの中の 1 つの並びで、まとまり（グループ・作業場所・固定・アーカイブ済み）の中はこの順に並べる。
 * まだ並べていない（position が null の）新しいチャットは、まとまりのいちばん上に新しい順
 */
export const byManual = (a: Chat, b: Chat): number => {
  if (a.position === null || b.position === null) {
    if (a.position === b.position) return b.id - a.id;
    return a.position === null ? -1 : 1;
  }
  return a.position - b.position || b.id - a.id;
};

/** まとまりの中の固定の範囲（bucketScopes の値） */
const pinnedScope = (key: string) => `${key}/pinned`;

/**
 * チャットの ID → 並べ替えられる範囲（いちばん外のまとまりのキー。中の固定は pinnedScope、アーカイブ済みはそのキー）。
 * ドラッグで並べ替えられるのは、同じ範囲のチャットどうしだけ（グループをまたぐ移動はグループのドロップ）
 */
export function bucketScopes(buckets: readonly ChatBucket[]): Map<number, string> {
  const scopes = new Map<number, string>();
  // まとめないときの「固定」は、残り（all）と同じ一覧の固定なので、グループの中の固定と同じ形にする（mixesPinned が同じ一覧と分かるように）
  const flatOf = (b: ChatBucket) => buckets.find((all) => all.kind === "all" && all.projectId === b.projectId);
  for (const b of buckets) {
    const list = b.kind === "pinned" ? flatOf(b) : b;
    const pinned = list ? pinnedScope(list.key) : b.key;
    for (const c of b.chats) scopes.set(c.id, c.pinned && !c.archived_at ? pinned : b.key);
    for (const c of b.archived?.chats ?? []) scopes.set(c.id, b.archived!.key);
  }
  return scopes;
}

/** 下書きのタブの、一覧のペインでの位置（チャットのタブのチャットの ID をペインの並びで・下書きのタブより前にあるチャットのタブの数） */
export interface DraftTabSpot {
  chatIds: readonly number[];
  before: number;
}

/**
 * 手動の並びで、下書きの行を置くチャット（その行のすぐ後ろに置く。タブの位置に合わせる）。一覧のペインのチャットのタブは
 * サイドバーの並び（orderOf）でチャットのタブの位置どうしを入れ替え、下書きのタブの位置は変えない（tabClusters.ts の orderLikeSidebar）ので、
 * 下書きのタブより前に見えるのは、並べ替えたチャットのタブの先頭から before 個。その中で、下書きと同じまとまりに出すチャット（eligible）の
 * いちばん後ろのもの。なければ null（まとまりのいちばん上に置く）
 */
export function draftAnchor(spot: DraftTabSpot, orderOf: ReadonlyMap<number, number>, eligible: (chatId: number) => boolean): number | null {
  const rank = (id: number) => orderOf.get(id) ?? Number.MAX_SAFE_INTEGER;
  // 同じ順位（並びにないもの）どうしはペインの順のまま（sort は安定。orderLikeSidebar と同じ）
  const shown = [...spot.chatIds].sort((a, b) => rank(a) - rank(b)).slice(0, spot.before);
  for (let i = shown.length - 1; i >= 0; i--) if (eligible(shown[i])) return shown[i];
  return null;
}

/**
 * 親のないチャットにした moved（1 つか、複数。複数なら渡した順のまま続けて）を、並び ids の target の前後へ入れた並び（もう ids にあれば、その位置からは外す。
 * target がなければ null）
 */
export function insertNear(ids: readonly number[], moved: number | readonly number[], target: number, side: DropSide): number[] | null {
  const added = [moved].flat();
  if (added.includes(target) || !ids.includes(target)) return null;
  const list = [...ids.filter((id) => !added.includes(id)), ...added];
  return moveInList(list, added, target, side) ?? list;
}

/**
 * moved（選んでいた複数も）を target の前後へ並べ替えられるか: 全部が target と同じ範囲（bucketScopes）のときだけ。
 * target が動かすものの中・範囲にないものが混ざる（ほかのグループ・アーカイブ済み・子チャット）なら false（グループの落とし先に任せ、全部をそのグループへ移す）
 */
export function canMoveTogether(scope: ReadonlyMap<number, string>, moved: readonly number[], target: number): boolean {
  const at = scope.get(target);
  return at !== undefined && moved.length > 0 && !moved.includes(target) && moved.every((id) => scope.get(id) === at);
}

/**
 * moved が target と同じまとまりのものだけで、固定したものとしていないものが混ざっているか。固定は別の範囲なのでまとめて並べ替えられず、
 * もう同じまとまりにあるので、外側の落とし先（グループなど）にもすることがない
 */
export function mixesPinned(scope: ReadonlyMap<number, string>, moved: readonly number[], target: number): boolean {
  const at = scope.get(target);
  if (at === undefined || moved.includes(target)) return false;
  const others = moved.map((id) => scope.get(id)).filter((s) => s !== at);
  return others.length > 0 && others.length < moved.length && others.every((s) => s !== undefined && (s === pinnedScope(at) || at === pinnedScope(s)));
}
