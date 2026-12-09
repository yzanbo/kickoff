// メニューバーの取り決め（コアがメインへ渡す材料の形と、設定の値の一覧）。コア・メインで同じ形を読む
import type { ChatTask } from "@shared/chat/chatTask";
import { COUNTED_COLUMNS, CORNER_COLUMNS, type CornerColumn, type CountedColumn } from "@shared/chat/stateCounts";

/** 一覧の並べ方（状態ごと = 作業中 → 回答待ち → 未読 → 失敗 / プロジェクトごと = サイドバーの並び） */
export const MENUBAR_ORDERS = ["status", "project"] as const;
export type MenubarOrder = (typeof MENUBAR_ORDERS)[number];
export const MENUBAR_ORDER_LABELS: Record<MenubarOrder, string> = { status: "状態ごと", project: "プロジェクトごと" };

/**
 * アイコンの右に数を並べる順と、設定で選べる状態（作業中 → 回答待ち → 未読。隅の左上 → 右上 → 左下と同じ読み順）。
 * 数は隅と同じ数え方（cornerColumnOf）なので、失敗の数は出さない
 */
export const MENUBAR_COUNT_ORDER: readonly CornerColumn[] = CORNER_COLUMNS;

/** 状態ごとの一覧の見出しの順（全体の並び: 作業中 → 回答待ち → 未読 → 失敗） */
export const MENUBAR_STATUS_ORDER: readonly CountedColumn[] = COUNTED_COLUMNS;

/** 一覧に出すチャット（作業中・回答待ち・未読・失敗のものだけ。アーカイブしたプロジェクト・チャットはコアが除く） */
export interface MenubarChat {
  id: number;
  /** チャットの名前（まだ付いていなければ null） */
  title: string | null;
  /** つながっているタスクの番号と状態（名前の前に番号、後ろに状態を添える。なければ null） */
  task: Pick<ChatTask, "number" | "state"> | null;
  projectId: number;
  /** 一覧の見出しの状態（状態の数と同じ決め方 countedColumnOf。失敗は手当てするまで失敗） */
  column: CountedColumn;
  /** 隅と右の数に数える状態（cornerColumnOf。読んだあとに残った失敗は null = 隅に出さない） */
  corner: CornerColumn | null;
  /** 最後に動いた時刻（ISO 8601。見出しの中はこの新しい順） */
  activeAt: string;
}

/** 一覧のプロジェクト（アーカイブしていないもの。並びはサイドバーと同じで、共通が先頭） */
export interface MenubarProject {
  id: number;
  name: string;
  /** 共通か（名前の代わりに「共通」と出す） */
  common: boolean;
}

/** メニューバーの設定（コアの設定 menubar_counts・menubar_order） */
export interface MenubarPrefs {
  /** アイコンの右に数を出す状態（空ならアイコンだけ） */
  counts: CornerColumn[];
  order: MenubarOrder;
}

/** コア → メインのメニューバーの材料（変わったときだけ送る） */
export interface MenubarSnapshot {
  chats: MenubarChat[];
  projects: MenubarProject[];
  prefs: MenubarPrefs;
}
