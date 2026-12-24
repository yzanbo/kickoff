// タブをタブの列のどこかへ落としたら、並びがどう変わるか（純粋）。入る位置の線を出すか・落としたときにすることを、どちらもこの 1 つで決める（StripOrder.placeOf）
import type { InsertSlot } from "@/features/panel/ui";
import { canMoveTogether } from "@/features/chatList/ui";
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";

/** pane = ペインの並びの、落とした位置へ移す / manual = サイドバーの手動の並びで、チャット moved を target の side の側へ動かす / null = 何も変わらない */
export type TabPlacement = { by: "pane" } | { by: "manual"; moved: number; target: number; side: DropSide } | null;

/** いまのタブの列（1 つのペイン） */
export interface StripState {
  /** ペインの並び */
  paneTabs: readonly string[];
  /** 見た目の並び（畳んで隠したタブは入らない） */
  display: readonly string[];
  /** ペインの並びを tabs にしたときの、見た目の並び */
  displayOf: (tabs: string[]) => readonly string[];
  /** タブが入っているまとまりのキー（まとめていなければ、どれも null） */
  groupOf: (key: string) => string | null;
  /** 並びをサイドバーから決めているタブ（一覧のペインのチャットのタブ）のチャットの ID。ペインの並びのままのタブは null */
  linkedChatOf: (key: string) => number | null;
  /** チャットの ID → サイドバーで並べ替えられる範囲（グループ・作業場所・固定・アーカイブ済み） */
  scope: ReadonlyMap<number, string>;
}

/**
 * key のタブを、見た目の並びの slot に落としたときの並べ方（over: カーソルのあるまとまりの枠のキー。枠の外なら null）。
 * - ほかのペイン・ほかの欄から来たタブは、このペインの、落とした位置へ移す
 * - ほかのまとまりへ落としたときは、どの並びも変えない（グループ・タスクを変えるのは useClusterTabDrop）
 * - 並びをサイドバーから決めているタブは、落とした位置の隣が同じ範囲のチャットなら、手動の並びでその隣へ動かす。隣がチャットでない・範囲が違うときは、
 *   ペインの並びを変えるとその位置に入る（新しいチャットのタブをまたぐなど）ときだけ動かす
 */
export function tabPlacement(key: string, { index, after }: InsertSlot, over: string | null, strip: StripState): TabPlacement {
  const { paneTabs, display, groupOf, linkedChatOf } = strip;
  if (!paneTabs.includes(key)) return { by: "pane" };
  const own = groupOf(key);
  const left = display[index - 1];
  const right = display[index];
  // 枠の外（枠と枠の間・タブの後ろの空いた所）は、線が付くタブのまとまり
  const marked = after ? left : (right ?? left);
  if ((over ?? (marked === undefined ? null : groupOf(marked))) !== own) return null;
  const moved = linkedChatOf(key);
  if (moved === null) return { by: "pane" };
  // 自分のいる所
  if (left === key || right === key) return null;

  // タブを消した・ほかのペインに置いたチャットはこの列に見えないので、並びが変わるかは、見えているチャットどうしで決める
  const shown = display.filter((k) => groupOf(k) === own).flatMap((k) => linkedChatOf(k) ?? []);
  const beside = (tab: string | undefined, side: DropSide): TabPlacement => {
    const target = tab === undefined || groupOf(tab) !== own ? null : linkedChatOf(tab);
    if (target === null || !canMoveTogether(strip.scope, [moved], target) || !moveInList(shown, moved, target, side)) return null;
    return { by: "manual", moved, target, side };
  };
  const manual = after ? (beside(left, "after") ?? beside(right, "before")) : (beside(right, "before") ?? beside(left, "after"));
  if (manual) return manual;

  const rest = paneTabs.filter((k) => k !== key);
  const at = right === undefined ? rest.length : rest.indexOf(right);
  const next = strip.displayOf([...rest.slice(0, at), key, ...rest.slice(at)]);
  const to = next.indexOf(key);
  return to >= 0 && next[to - 1] === left && next[to + 1] === right ? { by: "pane" } : null;
}
