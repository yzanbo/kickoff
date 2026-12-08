import { CORNER_COLUMNS, type CornerColumn } from "@shared/chat/stateCounts";
import type { Same } from "@shared/foundation/contract";
import type { StateBadges } from "@shared/foundation/ipc";

/**
 * 隅に数える状態（@shared/chat/stateCounts の cornerColumnOf）を表示位置と IPC のキーに対応させる。
 * 左上 作業中・右上 回答待ち・左下 未読（左上 → 右上 → 左下と読む順が全体の並びと同じ）。右下はアプリやデスクトップの印のために空ける。
 */
export const STATE_BADGE_LAYOUT = {
  running: { corner: "topLeft", ipcKey: "running" },
  needs_input: { corner: "topRight", ipcKey: "needsInput" },
  unread: { corner: "bottomLeft", ipcKey: "unread" },
} as const;

export type StateBadgeColumn = keyof typeof STATE_BADGE_LAYOUT;
true satisfies Same<StateBadgeColumn, CornerColumn>;
type StateBadgeKey = (typeof STATE_BADGE_LAYOUT)[StateBadgeColumn]["ipcKey"];
true satisfies Same<StateBadgeKey, keyof StateBadges["counts"]>;
true satisfies Same<StateBadgeKey, keyof StateBadges["colors"]>;

/** 隅の状態（全体の並びの順） */
export const STATE_BADGE_COLUMNS: readonly StateBadgeColumn[] = CORNER_COLUMNS;

/** 集計の列順を保ちつつ、IPC のキーで値をまとめる。 */
export function mapStateBadges<T>(value: (column: StateBadgeColumn) => T): Record<StateBadgeKey, T> {
  const entries = STATE_BADGE_COLUMNS.map((column) => [STATE_BADGE_LAYOUT[column].ipcKey, value(column)] as const);
  return Object.fromEntries(entries) as Record<StateBadgeKey, T>;
}
