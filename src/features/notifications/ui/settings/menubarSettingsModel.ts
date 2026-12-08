// 設定の「メニューバー」の「表示する数」の決め方（純粋）
import type { CornerColumn } from "@shared/chat/stateCounts";
import { MENUBAR_COUNT_ORDER } from "@shared/notifications/menubar";

/** チェックを付け外ししたあとの、数を出す状態（並べる順 MENUBAR_COUNT_ORDER にそろえ、知らない値は落とす） */
export function toggleMenubarCount(current: readonly CornerColumn[], column: CornerColumn, on: boolean): CornerColumn[] {
  return MENUBAR_COUNT_ORDER.filter((c) => (c === column ? on : current.includes(c)));
}
