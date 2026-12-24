// サイドバーで切り替えたプロジェクトの画面を開く（そのプロジェクトで最後に見ていた画面。なければボード）。
// 最後に見ていた画面の覚え（lastHashByProject）はアプリを閉じるまでの sessionStorage で、ウィンドウごとに分かれる。
// 画面を持つのはメインのウィンドウなので、覚えて読むのはメインのウィンドウだけ。サイドバーの別ウィンドウは覚えず、メインのウィンドウに頼む
import { useEffect } from "react";
import { isPopoutWindow } from "@/foundation/ui/navigation/popout";
import { href, navigate, routeProjectId, type Route } from "@/foundation/ui/navigation/router";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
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

/**
 * メインのウィンドウ: プロジェクトごとに最後に見ていた画面を覚え、サイドバーの別ウィンドウからの頼みを受けて開く。
 * 別ウィンドウでは覚えず受けない（別ウィンドウの route はメインのウィンドウの画面の写しで、覚えても読む所がない）
 */
export function useProjectScreens(route: Route) {
  const project = routeProjectId(route);
  useEffect(() => {
    if (isPopoutWindow() || project === null) return;
    // 新しいチャットの画面は覚えない（戻るたびに新しいチャットが開かないように）
    if (route.name === "newChat") return;
    writeSetting(storage.settings.lastHashByProject, { ...readSetting(storage.settings.lastHashByProject), [project]: href(route) });
  }, [route, project]);
  useEffect(() => {
    if (isPopoutWindow()) return;
    return onWindowMessage("sidebarShowProject", (m) => openProjectScreen(m.id));
  }, []);
}
