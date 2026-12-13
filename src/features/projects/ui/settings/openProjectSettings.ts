// プロジェクトの設定を、部品の外から節と項目を指して開く（⌘K の「設定」の行・AI の open_settings。開いた所の画面の部品が持つ「編集」とは別に、アプリのダイアログとして開く）
import { openAppDialog } from "@/foundation/ui/shell/points";
import { openSettings } from "@/features/settings/ui";

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** プロジェクトの設定（開いていれば、頼まれた節で開き直す） */
    projectSettings: ProjectSettingsRequest;
  }
}

/**
 * プロジェクトの設定への頼み。section = 開く節の id（設定の節 scope: "project" の id）。focus = 開いたときに見せる項目（SettingsMark の id。なければ節の頭）。
 * request = 頼むたびに変わる ID（開いたまま中で別の節を選んだあと、同じ節をもう一度頼まれても切り替えるため）
 */
export interface ProjectSettingsRequest {
  projectId: number;
  section: string;
  focus?: string;
  request: string;
}

/** プロジェクトの設定を、その節で開く（focus を渡すと、その項目までスクロールして少し光らせる。別ウィンドウからはメインのウィンドウで） */
export function openProjectSettings(projectId: number, section: string, { focus }: { focus?: string } = {}): void {
  openAppDialog("projectSettings", { projectId, section, ...(focus ? { focus } : {}), request: crypto.randomUUID() });
}

/** アプリの設定（projectId が null）かそのプロジェクトの設定を、その節で開く（item はその節の項目で、そこまでスクロールして少し光らせる。null は節の頭） */
export function openSettingsAt(projectId: number | null, section: string, item: string | null): void {
  const focus = item === null ? {} : { focus: item };
  if (projectId === null) openSettings(section, focus);
  else openProjectSettings(projectId, section, focus);
}
