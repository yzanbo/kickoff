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

/** 名前を並べる数（会話の記録などが何百件も入っていることがある） */
const NAMES_SHOWN = 20;

/** 選んでいないのに、一緒に消える行 */
export interface PurgedAlong {
  /** 先に別の行でゴミ箱に入れた子孫のチャットの数 */
  nestedChats?: number;
  /** 選んだプロジェクトの、先に別の行でゴミ箱に入れたものの名前 */
  projectItems?: readonly string[];
}

/** 入っている種類の分を 1 回ずつ。items は名前の一覧 */
export function purgeNotes(kinds: readonly TrashKind[], { nestedChats = 0, projectItems = [] }: PurgedAlong = {}): { text: string; items: string[] }[] {
  const note = (text: string, items: string[] = []) => ({ text, items });
  const more = projectItems.length - NAMES_SHOWN;
  return [
    ...[...new Set(kinds)].flatMap((kind) => PURGE_EXTRAS[kind] ?? []).map((text) => note(text)),
    ...(nestedChats > 0 ? [note(`先にゴミ箱に入れた子チャット ${nestedChats} 件も、一緒に消えます。`)] : []),
    ...(projectItems.length > 0 ? [note(`先にゴミ箱に入れた、このプロジェクトのもの ${projectItems.length} 件も、一緒に消えます。`, [...projectItems.slice(0, NAMES_SHOWN), ...(more > 0 ? [`ほか ${more} 件`] : [])])] : []),
  ];
}
