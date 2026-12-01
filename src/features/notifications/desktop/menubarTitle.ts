// メニューバーのアイコンの右の文字（純粋）: 選んだ状態の数を「作業中・未読・回答待ち」の順に状態の色で並べ、開発版は末尾に DEV。
// 色は Tray.setTitle の ANSI の色（macOS だけが読む）で付ける
import { MENUBAR_COUNT_ORDER } from "@shared/notifications/menubar";
import type { CountedColumn, StateCounts } from "@shared/chat/stateCounts";

/** 色を元に戻す（DEV はメニューバーの文字の色のまま出す） */
const ANSI_RESET = "\x1b[0m";

/**
 * 状態の色（ANSI の 16 色）。Electron の setTitle は 24 ビット（38;2;r;g;b）・256 色（38;5;n）を読まず、数字を別の指定として読む
 * （例: 38;2;228;150;47 の 47 が白い地になる）ので、画面の点の色に近い 16 色を使う。明るい 9x 番も同じ色に出るので 3x 番だけ。
 * 回答待ちのオレンジはないので黄、作業中は青（34 は紫に寄るので、点の空色 #65acee に近い水色）、未読は緑
 */
const ANSI_STATE_COLORS: Record<CountedColumn, string> = {
  running: "\x1b[36m",
  unread: "\x1b[32m",
  needs_input: "\x1b[33m",
};

export interface MenubarTitleInput {
  counts: StateCounts;
  /** 数を出す状態（設定 menubar_counts。並びは問わない） */
  shown: readonly CountedColumn[];
  /** 開発版か（製品版と並んだときに見分ける） */
  dev: boolean;
}

/** アイコンの右の文字（何も出さないときは空文字 = アイコンだけ） */
export function menubarTitle({ counts, shown, dev }: MenubarTitleInput): string {
  const numbers = MENUBAR_COUNT_ORDER.filter((column) => shown.includes(column) && counts[column] > 0).map((column) => `${ANSI_STATE_COLORS[column]}${counts[column]}`);
  const parts = numbers.length > 0 ? [`${numbers.join(" ")}${ANSI_RESET}`] : [];
  if (dev) parts.push("DEV");
  return parts.join(" ");
}
