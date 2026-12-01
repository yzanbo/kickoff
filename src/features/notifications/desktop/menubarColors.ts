// メニューバーの隅の点の色（右の数の色は ANSI の 16 色しか使えないので menubarTitle.ts）。メインには CSS がないので値を置くが、画面の状態の点（src/foundation/ui/styles/tokens.css の
// --dot-needs-input・--dot-running・--dot-unread）と同じ値にする（menubarColors.test.ts が tokens.css と突き合わせる）。
// ダーク / ライトは Kickoff のテーマでなく、メニューバーの明るさ（macOS の外観）で選ぶ
import type { CountedColumn } from "@shared/chat/stateCounts";

/** 色（0〜255 の r・g・b） */
export type Rgb = readonly [number, number, number];

export const MENUBAR_STATE_COLORS: Record<"dark" | "light", Record<CountedColumn, Rgb>> = {
  dark: { needs_input: [0xe4, 0x96, 0x2f], running: [0x65, 0xac, 0xee], unread: [0x45, 0xc6, 0x6d] },
  light: { needs_input: [0xb9, 0x75, 0x15], running: [0x12, 0x76, 0xc6], unread: [0x0c, 0x9d, 0x49] },
};

/** メニューバーの明るさに合わせた状態の色 */
export const menubarStateColor = (column: CountedColumn, dark: boolean): Rgb => MENUBAR_STATE_COLORS[dark ? "dark" : "light"][column];
