import { openAppDialog } from "@/foundation/ui/shell/points";

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** 設定のダイアログ（開く節の id = settingsSections の id。開いていれば、その節に切り替える） */
    settings: string;
  }
}

/** ⌘,・下の帯の歯車・メニューバーの「設定…」で開く節（設定の入口をどこから開いても同じ節にする） */
export const DEFAULT_SETTINGS_SECTION = "usage";

/** 設定のダイアログを、その節で開く（App が受け取る。チャット欄のマイクから「音声入力」を開くときなど。別ウィンドウからはメインのウィンドウで） */
export function openSettings(section: string) {
  openAppDialog("settings", section);
}
