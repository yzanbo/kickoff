// サイドバーで切り替えたプロジェクトの画面を開く（そのプロジェクトで最後に見ていた画面。なければボード）。
// 最後に見ていた画面の覚え（lastHashByProject）はアプリを閉じるまでの sessionStorage で、ウィンドウごとに分かれる。
// 画面を持つのはメインのウィンドウなので、サイドバーの別ウィンドウからはメインのウィンドウに頼み、メインのウィンドウの覚えで開く
import { useEffect } from "react";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { navigate } from "@/foundation/ui/navigation/router";
import { onWindowMessage, postToMainWindow } from "@/foundation/ui/navigation/windowBus";
import { readSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** サイドバーの別ウィンドウで切り替えたプロジェクトを、メインのウィンドウで開く（メインのウィンドウの覚えで、最後に見ていた画面へ） */
    sidebarShowProject: { id: number };
  }
}

/** このウィンドウの覚えで、そのプロジェクトの画面を開く */
function openProjectScreen(id: number) {
  const hash = readSetting(storage.settings.lastHashByProject)[id];
  if (hash) location.hash = hash;
  else navigate({ name: "project", id, tab: "board" });
}

/** サイドバーで切り替えたプロジェクトの画面を開く（別ウィンドウなら、メインのウィンドウに頼む） */
export function showProjectScreen(id: number) {
  if (isPopoutWindow()) postToMainWindow("sidebarShowProject", { id });
  else openProjectScreen(id);
}

/** メインのウィンドウ: サイドバーの別ウィンドウからの頼みを受けて開く（別ウィンドウでは受けない） */
export function useProjectScreenReceiver() {
  useEffect(() => {
    if (isPopoutWindow()) return;
    return onWindowMessage("sidebarShowProject", (m) => openProjectScreen(m.id));
  }, []);
}
