// メニューバーのメニューで選んだ画面（ボード・新しいチャット（共通）・設定）を、メインのウィンドウで開く。
// 窓を作り直したばかりで知らせを受けられなかった分も落とさないよう、読み込んだときにも引く（メインは受け取られるまで持っている）
import { useEffect } from "react";
import type { MenubarOpenTarget } from "@shared/notifications/ipc";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { navigate } from "@/foundation/ui/navigation/router";
import { openSettings } from "@/features/settings/ui";
import { onMenubarOpenRequested, takeMenubarOpenRequest } from "./native";

/** ⌘, と同じ節（settings の contributes.ts の settings.open） */
const SETTINGS_SECTION = "usage";

function openMenubarTarget(target: MenubarOpenTarget) {
  switch (target.kind) {
    case "board":
      if (target.projectId === null) navigate({ name: "allProjects" });
      else openTarget({ kind: "projectView", projectId: target.projectId, view: "board" });
      return;
    case "newChat":
      openTarget({ kind: "newChat", projectId: target.projectId });
      return;
    case "settings":
      openSettings(SETTINGS_SECTION);
      return;
  }
}

/** メインのウィンドウの殻で呼ぶ */
export function useMenubarOpens() {
  useEffect(() => {
    let alive = true;
    const take = () =>
      void takeMenubarOpenRequest().then((target) => {
        if (alive && target) openMenubarTarget(target);
      });
    take();
    const off = onMenubarOpenRequested(take);
    return () => {
      alive = false;
      off();
    };
  }, []);
}
