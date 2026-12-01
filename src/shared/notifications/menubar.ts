// メニューバーの取り決め（コアがメインへ渡す材料の形と、設定の値の一覧）。コア・メインで同じ形を読む
import type { CountedColumn } from "@shared/chat/stateCounts";

/** 一覧の並べ方（状態ごと = 回答待ち → 未読 → 作業中 / プロジェクトごと = サイドバーの並び） */
export const MENUBAR_ORDERS = ["status", "project"] as const;
export type MenubarOrder = (typeof MENUBAR_ORDERS)[number];
export const MENUBAR_ORDER_LABELS: Record<MenubarOrder, string> = { status: "状態ごと", project: "プロジェクトごと" };

/** アイコンの右に数を並べる順（作業中・未読・回答待ち。Dock の隅の左上・右上・左下と同じ読み順） */
export const MENUBAR_COUNT_ORDER = ["running", "unread", "needs_input"] as const satisfies readonly CountedColumn[];

/** 状態ごとの一覧の見出しの順（手を止めて待っているものほど上） */
export const MENUBAR_STATUS_ORDER = ["needs_input", "unread", "running"] as const satisfies readonly CountedColumn[];

/** 一覧に出すチャット（作業中・未読・回答待ちのものだけ。アーカイブしたプロジェクト・チャットはコアが除く） */
export interface MenubarChat {
  id: number;
  /** チャットの名前（まだ付いていなければ null） */
  title: string | null;
  projectId: number;
  column: CountedColumn;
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
  counts: CountedColumn[];
  order: MenubarOrder;
}

/** コア → メインのメニューバーの材料（変わったときだけ送る） */
export interface MenubarSnapshot {
  chats: MenubarChat[];
  projects: MenubarProject[];
  prefs: MenubarPrefs;
}
