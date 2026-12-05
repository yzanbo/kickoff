// 通知の設定
import { setting, type SettingTable } from "@shared/foundation/contract/settings";
import type { CountedColumn } from "@shared/chat/stateCounts";
import { MENUBAR_COUNT_ORDER, type MenubarOrder } from "./menubar";

export const notificationSettings = {
  /** チャットの完了・失敗・回答待ちを Mac の通知で知らせる */
  desktop_notifications: setting({ default: true }),
  /** Dock の Kickoff のアイコンの隅に、作業中・未読・回答待ちのチャットの数を状態の色の丸で出す */
  dock_badge: setting({ default: true }),
  /** メニューバーのアイコンの右に数を出す状態（空ならアイコンだけ。隅の点はこれに関係なく出す）。コアに置くのは、ウィンドウがなくてもメインが読むため */
  menubar_counts: setting<CountedColumn[]>({ default: [...MENUBAR_COUNT_ORDER] }),
  /** メニューバーの一覧の並べ方 */
  menubar_order: setting<MenubarOrder>({ default: "status" }),
} as const satisfies SettingTable;
