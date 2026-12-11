import { useSetting } from "@/foundation/ui/hooks/useSetting";
import type { SettingValue } from "@/foundation/ui/storage";
import { storage as shellStorage } from "@/foundation/ui/storage/storage";

/**
 * ステータスバー（設定・接続・ブランチ・使用状況）の出し方。
 * show = 表示 / hover = マウスを画面の下端に寄せたときだけ、画面の上に重ねて出す（ふだんは縦の幅を取らない）/ hide = 非表示（設定は ⌘, から）
 */
export type StatusBarMode = SettingValue<typeof shellStorage.settings.statusBarMode>;
export const STATUS_BAR_MODES = shellStorage.settings.statusBarMode.choices;

/** 出し方の名前（設定の「表示」と、ステータスバーの右クリックのメニューで共通） */
export const STATUS_BAR_MODE_LABELS: Record<StatusBarMode, string> = { show: "表示", hover: "寄せたときだけ表示", hide: "非表示" };

/** ステータスバーの出し方（どの画面でも同じ） */
export function useStatusBarMode() {
  return useSetting(shellStorage.settings.statusBarMode);
}
