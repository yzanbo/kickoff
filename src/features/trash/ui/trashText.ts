// ゴミ箱の一覧の文（純粋な関数）
import { purgeNotes, type PurgedAlong } from "@shared/trash/purgeNotes";
import { TRASH_KEEP_DAYS, TRASH_KEPT_REASON_LABELS, type TrashItem, type TrashKind, type TrashPurgeResult } from "@shared/trash/types";

/** 消えるまでの残り（「あと 2 日 5 時間」「あと 3 時間」「あと 12 分」） */
export function remainingText(expiresAt: string, now: number): string {
  const min = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 60_000));
  const days = Math.floor(min / (24 * 60));
  const hours = Math.floor((min % (24 * 60)) / 60);
  if (days > 0) return `あと ${days} 日${hours > 0 ? ` ${hours} 時間` : ""}`;
  if (hours > 0) return `あと ${hours} 時間`;
  return `あと ${min % 60} 分`;
}

/** 行の残りの時間の所の文（消そうとして消せなかったものは、残りの時間の代わりに理由） */
export function remainingLabel(item: Pick<TrashItem, "expires_at" | "kept_reason">, now: number): string {
  return item.kept_reason ? `まだ消せません（${TRASH_KEPT_REASON_LABELS[item.kept_reason]}）` : remainingText(item.expires_at, now);
}

/** 残りの時間の所の吹き出し（消せなかったものは、消す時刻を過ぎていれば試し直していることを、まだなら、その時刻から試すことを言う） */
export function expiryTitle(item: Pick<TrashItem, "expires_at" | "kept_reason">, now: number): string {
  const at = new Date(item.expires_at).toLocaleString();
  if (!item.kept_reason) return `${at} に消えます`;
  return Date.parse(item.expires_at) <= now ? `${at} に消す予定でした。1 時間ごとに試し直します` : `${at} を過ぎたら、1 時間ごとに試し直します`;
}

/** 完全に消したあとの知らせ（name は 1 件だけ消したときの名前。残したもの・外しただけのものは、消した数に入れずに別に言う） */
export function purgedText({ purged, released, kept }: TrashPurgeResult, name?: string): string {
  const what = (count: number) => (name === undefined ? `${count} 件` : `「${name}」`);
  const reasons = [...new Set(kept.map((k) => TRASH_KEPT_REASON_LABELS[k.reason]))].join("・");
  const parts = [
    ...(purged > 0 ? [`${what(purged)}を完全に消しました`] : []),
    ...(kept.length > 0 ? [`${what(kept.length)}はまだ消せないので、ゴミ箱に残しました（${reasons}）`] : []),
    ...(released > 0 ? [`${what(released)}は使われているので、消さずにゴミ箱から外しました`] : []),
  ];
  return parts.length > 0 ? parts.join("。") : "もうゴミ箱にありませんでした";
}

/**
 * 完全に消す前の確かめの文（1 件なら種類ごとに一緒に消えるもの、いくつもなら入っている種類の分を添える）。
 * along は、選んでいないのに一緒に消える行（まとめて消すときの子孫のチャットは、その行も並んでいるので渡さない）
 */
export function purgeMessage(kinds: readonly TrashKind[], along?: PurgedAlong): string {
  const notes = purgeNotes(kinds, along).map(({ text, items }) => (items.length === 0 ? text : `${text}（${items.join("、")}）`));
  return [`${TRASH_KEEP_DAYS} 日を待たずに、いますぐ消します。元に戻せません。`, ...notes].join("");
}
