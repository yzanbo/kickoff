// Dock の出し入れの殻（Electron）: アプリのウィンドウ（メインのウィンドウ・別ウィンドウ・埋め込みブラウザの開発者ツールのウィンドウなど、BrowserWindow のすべて）を数え、
// 決め方 dockPresenceRules.ts に渡す。画面の開発者ツール（openDevTools）は BrowserWindow ではないので数に入らない
import { app, BrowserWindow } from "electron";
import { systemClock } from "@/foundation/core/clock";
import { desktopPlatform } from "@/foundation/desktop/platform/index";
import { reapplyDockIcon } from "./dockIcon";
import { createDockPresence } from "./dockPresenceRules";

/** ウィンドウを数え始める（起動のときにウィンドウを作るかを決めたあとに 1 回。ウィンドウがなければすぐ Dock から消す） */
export function watchDockPresence() {
  const dock = desktopPlatform.dock;
  if (!dock) return;
  const open = new Set<BrowserWindow>();
  const presence = createDockPresence({
    // 出し直したら、いまのアイコン（状態の数）を当て直す（出ていない間に当てた絵は使われないことがある。dockIcon.ts）
    show: () => void dock.show().then(reapplyDockIcon, () => {}),
    hide: () => dock.hide(),
    visible: dock.isVisible(),
    clock: systemClock,
  });
  const track = (win: BrowserWindow) => {
    open.add(win);
    win.once("closed", () => {
      open.delete(win);
      presence.update(open.size);
    });
  };
  for (const win of BrowserWindow.getAllWindows()) track(win);
  app.on("browser-window-created", (_e, win) => {
    track(win);
    presence.update(open.size);
  });
  presence.update(open.size);
}
