// ゴミ箱の一覧の文（純粋な関数）
import { SESSION_KEPT_REASON_LABELS, TRASH_KEEP_DAYS, type TrashItem, type TrashKind, type TrashPurgeResult } from "@shared/trash/types";

/** 消えるまでの残り（「あと 2 日 5 時間」「あと 3 時間」「あと 12 分」） */
export function remainingText(expiresAt: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 60_000));
  const days = Math.floor(min / (24 * 60));
  const hours = Math.floor((min % (24 * 60)) / 60);
  if (days > 0) return `あと ${days} 日${hours > 0 ? ` ${hours} 時間` : ""}`;
  if (hours > 0) return `あと ${hours} 時間`;
  return `あと ${min % 60} 分`;
}

/** 行の残りの時間の所の文（消そうとして消せなかったものは、残りの時間の代わりに理由） */
export function remainingLabel(item: Pick<TrashItem, "expires_at" | "kept_reason">, now = Date.now()): string {
  return item.kept_reason ? `まだ消せません（${SESSION_KEPT_REASON_LABELS[item.kept_reason]}）` : remainingText(item.expires_at, now);
}

/** 残りの時間の所の吹き出し（消せなかったものは、消す時刻を過ぎていれば試し直していることを、まだなら、その時刻から試すことを言う） */
export function expiryTitle(item: Pick<TrashItem, "expires_at" | "kept_reason">, now = Date.now()): string {
  const at = new Date(item.expires_at).toLocaleString();
  if (!item.kept_reason) return `${at} に消えます`;
  return Date.parse(item.expires_at) <= now ? `${at} に消す予定でした。1 時間ごとに試し直します` : `${at} を過ぎたら、1 時間ごとに試し直します`;
}

/** 完全に消したあとの知らせ（name は 1 件だけ消したときの名前。残したもの・外しただけのものは、消した数に入れずに別に言う） */
export function purgedText({ purged, released, kept }: TrashPurgeResult, name?: string): string {
  const what = (count: number) => (name === undefined ? `${count} 件` : `「${name}」`);
  const reasons = [...new Set(kept.map((k) => SESSION_KEPT_REASON_LABELS[k.reason]))].join("・");
  const parts = [
    ...(purged > 0 ? [`${what(purged)}を完全に消しました`] : []),
    ...(kept.length > 0 ? [`${what(kept.length)}はまだ消せないので、ゴミ箱に残しました（${reasons}）`] : []),
    ...(released > 0 ? [`${what(released)}は使われているので、消さずにゴミ箱から外しました`] : []),
  ];
  return parts.length > 0 ? parts.join("。") : "もうゴミ箱にありませんでした";
}

/** 完全に消す前の確かめの文で、種類ごとに一緒に消えるもの（ファイル・フォルダは名前だけで分かるので添えない） */
const PURGE_EXTRAS: Partial<Record<TrashKind, string>> = {
  chat: "チャットは会話の記録ごと消えます。",
  project: "プロジェクトのチャット・DB の接続・定型文・設定ごと消えます（プロジェクトのフォルダは消えません）。",
  session: "AI の側の会話が消えます。ターミナルで開いて続きを話していても、その続きごと消えます。",
  worktree: "ワークツリーのフォルダは、コミットしていない変更・無視しているファイルごと消えます。控えに入れた、取り込んでいないコミットも消えます。",
  branch: "控えに入れた、そのブランチのコミットも消えます。",
  reset_commits: "控えに入れた、リセットで外れたコミットも消えます。",
};

/**
 * 完全に消す前の確かめの文（1 件なら種類ごとに一緒に消えるもの、いくつもなら入っている種類の分を添える）。
 * nestedChats は、先に別の行でゴミ箱に入れた子孫のチャットの数（まとめて消すときは、その行も並んでいるので添えない）
 */
export function purgeMessage(kinds: readonly TrashKind[], nestedChats = 0): string {
  const extras = [...new Set(kinds)].flatMap((kind) => PURGE_EXTRAS[kind] ?? []);
  return [`${TRASH_KEEP_DAYS} 日を待たずに、いますぐ消します。元に戻せません。`, ...extras, nestedChats > 0 ? `先にゴミ箱に入れた子チャット ${nestedChats} 件も、一緒に消えます。` : ""].join("");
}
