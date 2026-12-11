import { openAppDialog } from "@/foundation/ui/shell/points";

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** 設定のダイアログ（開いていれば、その節に切り替える） */
    settings: SettingsRequest;
  }
}

/**
 * 設定のダイアログへの頼み。section = 開く節の id（settingsSections の id）。
 * request = 頼むたびに変わる ID（開いたまま中で別の節を選んだあと、同じ節をもう一度頼まれても切り替えるため。ほかのウィンドウからの頼みと重ならないよう乱数）
 */
export interface SettingsRequest {
  section: string;
  request: string;
}

/** ⌘,・ステータスバーの歯車・メニューバーの「設定…」で開く節（設定の入口をどこから開いても同じ節にする） */
export const DEFAULT_SETTINGS_SECTION = "usage";

/** 設定のダイアログを、その節で開く（App が受け取る。チャット欄のマイクから「音声入力」を開くときなど。別ウィンドウからはメインのウィンドウで） */
export function openSettings(section: string) {
  openAppDialog("settings", { section, request: crypto.randomUUID() });
}
