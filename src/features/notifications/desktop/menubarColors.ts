// メニューバーの状態の色（隅の点・右の数・メニューの行の点）。メインには CSS がないので値を置くが、画面の状態の点（src/foundation/ui/styles/tokens.css の
// --dot-needs-input・--dot-running・--dot-unread・--dot-failed）と同じ値にする（menubarColors.test.ts が tokens.css と突き合わせる）。
// ダーク / ライトのどちらを使うかは、補助コマンドが描くときのメニューバー・メニューの外観で選ぶ（Kickoff のテーマではない）
import type { CountedColumn } from "@shared/chat/stateCounts";
import type { MenubarColorPair } from "@shared/notifications/menubarHelper";

export const MENUBAR_STATE_COLORS: Record<CountedColumn, MenubarColorPair> = {
  needs_input: { dark: "#e4962f", light: "#b97515" },
  running: { dark: "#65acee", light: "#1276c6" },
  unread: { dark: "#45c66d", light: "#0c9d49" },
  failed: { dark: "#f06d5f", light: "#e4312b" },
};
