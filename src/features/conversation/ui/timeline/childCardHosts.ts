// 子チャットのチップ（カード・ゴミ箱の子・外した子のお知らせ）を、親の流れのどの行の下に出すかを決める（純粋）
import type { AnchoredSlot, ChildCardSlot } from "@/features/childChats/ui";
import type { TimelineItem } from "@/features/conversation/ui/timelineItems";
import { rowKindOf } from "./rowKinds";

/** 流れの先頭に出すチップの置き場（親に記録がまだないときに作った子チャット） */
export const HEAD_HOST = "head";

const NO_HOSTS: ReadonlyMap<string, ChildCardSlot[]> = new Map();

const isUserRow = (item: TimelineItem) => item.kind === "event" && item.event.type === "user";
/** その行そのものの下に出す行: 自分の発言・サブエージェントのカード・AI が子チャットを作った呼び出し */
const hostsItself = (item: TimelineItem) => isUserRow(item) || item.kind === "subagent" || item.kind === "createdChild";

/** 行ごとの、区切りの終わりの行（次の自分の発言の手前。後ろからたどる） */
function segmentEnds(items: readonly TimelineItem[]): number[] {
  const ends = new Array<number>(items.length);
  let end = items.length - 1;
  for (let i = items.length - 1; i >= 0; i--) {
    ends[i] = end;
    if (isUserRow(items[i])) end = i - 1;
  }
  return ends;
}

/** その記録から聞いたチップを下に出す行の番号（流れに出していない・読んだ範囲より前なら -1。決まりは childCardHostsOf） */
export function hostIndexOf(items: readonly TimelineItem[], anchor: number, ends: readonly number[] = segmentEnds(items)): number {
  const exact = items.findIndex((item) => rowKindOf(item).contains(item, anchor));
  if (exact >= 0) return hostsItself(items[exact]) ? exact : ends[exact];
  const before = items.findLastIndex((item) => (rowKindOf(item).firstEventId(item) ?? Infinity) <= anchor);
  return before >= 0 ? Math.max(before, ends[before]) : -1;
}

/**
 * チップの置き場: 行のキー（流れの先頭は HEAD_HOST）→ その下に出すチップ（作った順）。
 * - 聞いた記録が、自分の発言・サブエージェントのカード・AI が子チャットを作った呼び出しなら、その行の下
 * - ほかの記録（返答・ツール・作業の終わり・お知らせなど）なら、その返答の区切り = 次の自分の発言の手前の、最後の行の下
 *   （返答を割らない。作業中は、書き進むごとに最後の行へ付いていく）
 * - 聞いた記録が行にない（出さない種類・サブエージェントの中の記録）なら、その手前の行から同じ決まりで区切りの下
 * - 聞いた記録がない（親に記録がまだなかった）チップは、流れを最初から読んでいるときだけ先頭に出す。
 *   読んだ範囲より前の記録から聞いたチップは出さない（読み足すと出る）
 */
export function childCardHostsOf(items: readonly TimelineItem[], slots: readonly AnchoredSlot[], opts: { hasEarlier: boolean }): ReadonlyMap<string, ChildCardSlot[]> {
  if (slots.length === 0) return NO_HOSTS;
  const ends = segmentEnds(items);
  const hostOf = (anchor: number | null): string | null => {
    const index = anchor === null ? -1 : hostIndexOf(items, anchor, ends);
    if (index >= 0) return items[index].key;
    return opts.hasEarlier ? null : HEAD_HOST;
  };
  const hosts = new Map<string, AnchoredSlot[]>();
  for (const anchored of slots) {
    const key = hostOf(anchored.anchor);
    if (key === null) continue;
    const list = hosts.get(key);
    if (list) list.push(anchored);
    else hosts.set(key, [anchored]);
  }
  return new Map([...hosts].map(([key, list]) => [key, list.sort((a, b) => a.order - b.order).map((a) => a.slot)]));
}
