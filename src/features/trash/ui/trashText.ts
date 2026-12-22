// ゴミ箱の一覧の文（純粋な関数）
import { TRASH_KEEP_DAYS, type TrashKind } from "@shared/trash/types";

/** 消えるまでの残り（「あと 2 日 5 時間」「あと 3 時間」「あと 12 分」） */
export function remainingText(expiresAt: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 60_000));
  const days = Math.floor(min / (24 * 60));
  const hours = Math.floor((min % (24 * 60)) / 60);
  if (days > 0) return `あと ${days} 日${hours > 0 ? ` ${hours} 時間` : ""}`;
  if (hours > 0) return `あと ${hours} 時間`;
  return `あと ${min % 60} 分`;
}

/** 完全に消す前の確かめの文で、種類ごとに一緒に消えるもの（ファイル・フォルダは名前だけで分かるので添えない） */
const PURGE_EXTRAS: Partial<Record<TrashKind, string>> = {
  chat: "チャットは会話の記録ごと消えます。",
  project: "プロジェクトのチャット・DB の接続・定型文・設定ごと消えます（プロジェクトのフォルダは消えません）。",
  session: "会話記録のファイルが消えます。",
  worktree: "ワークツリーのフォルダは、コミットしていない変更・無視しているファイルごと消えます。控えに入れた、取り込んでいないコミットも消えます。",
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
