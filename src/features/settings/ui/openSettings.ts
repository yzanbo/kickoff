import { SHORTCUTS_SECTION_NAME } from "@shared/settings/settingsNames";
import { openAppDialog } from "@/foundation/ui/shell/points";

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** 設定のダイアログ（開いていれば、その節に切り替える） */
    settings: SettingsRequest;
  }
}

/**
 * 設定のダイアログへの頼み。section = 開く節の id（settingsSections の id）。focus = 開いたときに見せる節の中の 1 行（ショートカットは操作の id。なければ節の頭）。
 * request = 頼むたびに変わる ID（開いたまま中で別の節を選んだあと、同じ節をもう一度頼まれても切り替えるため。ほかのウィンドウからの頼みと重ならないよう乱数）
 */
export interface SettingsRequest {
  section: string;
  focus?: string;
  request: string;
}

/** ⌘,・ステータスバーの歯車・メニューバーの「設定…」で開く節（設定の入口をどこから開いても同じ節にする） */
export const DEFAULT_SETTINGS_SECTION = "usage";

/**
 * 設定のダイアログを、その節で開く（App が受け取る。チャット欄のマイクから「音声入力」を開くときなど。別ウィンドウからはメインのウィンドウで）。
 * focus を渡すと、節の中のそれ（ショートカットの操作の行・項目の目印 SettingsMark）までスクロールして少し光らせる（⌘K の「キーを付ける」・設定の項目の行）
 */
export function openSettings(section: string, { focus }: { focus?: string } = {}) {
  openAppDialog("settings", { section, ...(focus ? { focus } : {}), request: crypto.randomUUID() });
}

/** 「ショートカット」の節の id（外から行を指して開く openShortcutRow） */
const SHORTCUTS_SECTION = SHORTCUTS_SECTION_NAME.id;

/** 設定の「ショートカット」を、その操作の行までスクロールして少し光らせて開く（⌘K の「キーを付ける」） */
export const openShortcutRow = (commandId: string) => openSettings(SHORTCUTS_SECTION, { focus: commandId });
