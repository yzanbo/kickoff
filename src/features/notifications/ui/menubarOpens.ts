// メニューバーのメニューで選んだ画面（ボード・新しいチャット（共通）・設定）を、メインのウィンドウで開く（メインは受け取られるまで持っている）
import type { MenubarOpenTarget } from "@shared/notifications/ipc";
import { useOpenRequest } from "@/foundation/ui/hooks/useOpenRequest";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { navigate } from "@/foundation/ui/navigation/router";
import { DEFAULT_SETTINGS_SECTION, openSettings } from "@/features/settings/ui";
import { ALL_PROJECTS_ROUTE } from "@/features/projects/ui";
import { onMenubarOpenRequested, takeMenubarOpenRequest } from "./native";

function openMenubarTarget(target: MenubarOpenTarget) {
  // 選んだ画面が、開いたままの設定などの後ろに隠れないように（設定は上に開くので、そのまま）
  if (target.kind !== "settings") revealPage();
  switch (target.kind) {
    case "board":
      if (target.projectId === null) navigate(ALL_PROJECTS_ROUTE);
      else openTarget({ kind: "projectView", projectId: target.projectId, view: "board" });
      return;
    case "newChat":
      openTarget({ kind: "newChat", projectId: target.projectId });
      return;
    case "settings":
      openSettings(DEFAULT_SETTINGS_SECTION);
      return;
  }
}

/** メインのウィンドウの殻で呼ぶ */
export function useMenubarOpens() {
  useOpenRequest(takeMenubarOpenRequest, onMenubarOpenRequested, openMenubarTarget);
}
