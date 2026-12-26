// ゴミ箱のものを完全に消すと、一緒に消えるもの（ゴミ箱の画面と、設定の「ストレージ」の確かめで同じ文を出す）
import type { TrashKind } from "./types";

/** 種類ごとに一緒に消えるもの（ファイル・フォルダは名前だけで分かるので添えない） */
const PURGE_EXTRAS: Partial<Record<TrashKind, string>> = {
  chat: "チャットは会話の記録ごと消えます。",
  project: "プロジェクトのチャット・DB の接続・定型文・設定ごと消えます（プロジェクトのフォルダは消えません）。",
  session: "AI の側の会話が消えます。ターミナルで開いて続きを話していても、その続きごと消えます。",
  worktree: "ワークツリーのフォルダは、コミットしていない変更・無視しているファイルごと消えます。控えに入れた、取り込んでいないコミットも消えます。",
  branch: "控えに入れた、そのブランチのコミットも消えます。",
  reset_commits: "控えに入れた、リセットで外れたコミットも消えます。",
};

/** 入っている種類の分を 1 回ずつ。nestedChats は、先に別の行でゴミ箱に入れた子孫のチャットの数 */
export function purgeNotes(kinds: readonly TrashKind[], nestedChats = 0): string[] {
  const extras = [...new Set(kinds)].flatMap((kind) => PURGE_EXTRAS[kind] ?? []);
  return [...extras, ...(nestedChats > 0 ? [`先にゴミ箱に入れた子チャット ${nestedChats} 件も、一緒に消えます。`] : [])];
}
