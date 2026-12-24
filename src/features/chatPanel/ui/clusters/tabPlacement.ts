// タブをタブの列のどこかへ落としたら、並びがどう変わるか（純粋）。入る位置の線を出すか・落としたときにすることを、どちらもこの 1 つで決める（StripOrder.placeOf）
import type { InsertSlot } from "@/features/panel/ui";
import { canMoveTogether } from "@/features/chatList/ui";
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";

/** pane = ペインの並びの、at 番目のタブの前へ移す（移す前の並びで数え、いちばん後ろは並びの長さ）/ manual = サイドバーの手動の並びで、チャット moved を target の side の側へ動かす / null = 何も変わらない */
export type TabPlacement = { by: "pane"; at: number } | { by: "manual"; moved: number; target: number; side: DropSide } | null;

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

/** 落とした位置: 見た目の左右のタブ（端ならない）と、線を左のタブの後ろに付けるか */
interface Spot {
  left: string | undefined;
  right: string | undefined;
  after: boolean;
}

/**
 * key のタブを、自分のまとまりの中で left と right の間に出すには、ペインの並びの何番目のタブの前へ入れるか（移す前の並びで数える。どこへ入れても間に出なければ null）。
 * 見た目は、ペインの並びのチャットのタブどうしをサイドバーの順に入れ替え、まとまりごとに寄せたものなので、right の前へ入れても right の前に出るとは限らない。
 * 入れてみた見た目（displayOf）で確かめる。まとまりどうしの順は、中のタブがペインの並びに出てくる順で変わることがあるので、比べない
 */
function landingOf(key: string, { left, right }: Spot, { paneTabs, displayOf, groupOf, linkedChatOf }: StripState): number | null {
  const own = groupOf(key);
  const inOwn = (tab: string | undefined) => (tab !== undefined && groupOf(tab) === own ? tab : undefined);
  const [before, behind] = [inOwn(left), inOwn(right)];
  const rest = paneTabs.filter((k) => k !== key);
  const beside = [right === undefined ? rest.length : rest.indexOf(right), left === undefined ? 0 : rest.indexOf(left) + 1];
  // 並びをサイドバーから決めているタブは、どこへ入れてもサイドバーの順の所に出るので、隣だけを試す（ドラッグで動くたびに、全部の位置を試さない）
  const tries = linkedChatOf(key) === null ? [...beside, ...rest.keys(), rest.length] : beside;
  const at = tries.find((i) => {
    const next = displayOf([...rest.slice(0, i), key, ...rest.slice(i)]).filter((k) => groupOf(k) === own);
    const to = next.indexOf(key);
    return to >= 0 && next[to - 1] === before && next[to + 1] === behind;
  });
  if (at === undefined) return null;
  return at < rest.length ? paneTabs.indexOf(rest[at]) : paneTabs.length;
}

/**
 * key のタブを、見た目の並びの slot に落としたときの並べ方（over: カーソルのあるまとまりの枠のキー。枠の外なら null）。
 * - ほかのペイン・ほかの欄から来たタブは、このペインの、落とした位置へ移す（サイドバーの順に出るチャットなど、その位置に出せないものは、右のタブの前）
 * - ほかのまとまりへ落としたときは、どの並びも変えない（グループ・タスクを変えるのは useClusterTabDrop）
 * - 並びをサイドバーから決めているタブは、落とした位置の隣が同じ範囲のチャットなら、手動の並びでその隣へ動かす。隣がチャットでない・範囲が違うときは、
 *   ペインの並びを変えるとその位置に入る（新しいチャットのタブをまたぐなど）ときだけ動かす
 */
export function tabPlacement(key: string, { index, after }: InsertSlot, over: string | null, strip: StripState): TabPlacement {
  const { paneTabs, display, groupOf } = strip;
  const left = display[index - 1];
  const right = display[index];
  const spot: Spot = { left, right, after };
  if (!paneTabs.includes(key)) return { by: "pane", at: landingOf(key, spot, strip) ?? (right === undefined ? paneTabs.length : paneTabs.indexOf(right)) };
  const own = groupOf(key);
  // 枠の外（枠と枠の間・タブの後ろの空いた所）は、線が付くタブのまとまり
  const marked = after ? left : (right ?? left);
  if ((over ?? (marked === undefined ? null : groupOf(marked))) !== own) return null;
  // 自分のいる所
  if (left === key || right === key) return null;
  const manual = manualPlacement(key, spot, strip);
  if (manual) return manual;
  const at = landingOf(key, spot, strip);
  return at === null ? null : { by: "pane", at };
}

/** 並びをサイドバーから決めているタブを、落とした位置の隣のチャットの前・後ろへ、手動の並びで動かす（ほかのタブ・隣と並べ替えられない・並びが変わらないなら null） */
function manualPlacement(key: string, { left, right, after }: Spot, { display, groupOf, linkedChatOf, scope }: StripState): TabPlacement {
  const moved = linkedChatOf(key);
  if (moved === null) return null;
  const own = groupOf(key);
  // タブを消した・ほかのペインに置いたチャットはこの列に見えないので、並びが変わるかは、見えているチャットどうしで決める
  const shown = display.filter((k) => groupOf(k) === own).flatMap((k) => linkedChatOf(k) ?? []);
  const beside = (tab: string | undefined, side: DropSide): TabPlacement => {
    const target = tab === undefined || groupOf(tab) !== own ? null : linkedChatOf(tab);
    if (target === null || !canMoveTogether(scope, [moved], target) || !moveInList(shown, moved, target, side)) return null;
    return { by: "manual", moved, target, side };
  };
  return after ? (beside(left, "after") ?? beside(right, "before")) : (beside(right, "before") ?? beside(left, "after"));
}
