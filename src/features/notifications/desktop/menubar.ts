// メニューバーのアイコンの部品（メイン）: コアから届いた材料（notifications.menubar）で、絵（隅の点・更新の印）と右の文字（数・DEV）を当てる。
// メニューバーの明るさが変わったら描き直す（点と数の色は明るさで選ぶため）。メニューの中身は仮で「Kickoff を終了」だけ
import { app, nativeTheme } from "electron";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import type { MenubarSnapshot } from "@shared/notifications/menubar";
import { menubarModel } from "@shared/notifications/menubarModel";
import { createStatusTray, type StatusTray } from "@/foundation/desktop/app/statusTray";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { menubarIcon } from "./menubarIconModel";
import { menubarTitle } from "./menubarTitle";

/** いつも 2 倍で描く（1 倍の画面では macOS が縮める。メニューバーがどの画面にあるかを追わなくてよい） */
const SCALE_FACTOR = 2;

let tray: StatusTray | null = null;
/** 最後に届いた材料（届く前は null = 点も数もない K だけ） */
let snapshot: MenubarSnapshot | null = null;

function render() {
  if (!tray) return;
  const counts = snapshot ? menubarModel(snapshot).counts : EMPTY_STATE_COUNTS;
  // Kickoff のテーマでなく macOS の外観（themeSource は変えていないので、OS のダーク・ライトがそのまま出る）
  const dark = nativeTheme.shouldUseDarkColors;
  const icon = menubarIcon({ counts, update: false, dark, scaleFactor: SCALE_FACTOR });
  tray.show({
    bitmap: icon,
    template: icon.template,
    title: menubarTitle({ counts, shown: snapshot?.prefs.counts ?? [], dev: !app.isPackaged }),
    tooltip: app.isPackaged ? "Kickoff" : "Kickoff Dev",
  });
}

export const menubarDesktop = defineDesktopPart({
  name: "menubar",
  // コアを作るのは whenReady のあとなので、ここで Tray を作れる（コアの準備を待たずに K だけ先に出す）
  connectCore(core) {
    tray = createStatusTray(() => [{ label: "Kickoff を終了", accelerator: "Command+Q", click: () => app.quit() }]);
    core.on("notifications.menubar", (next) => {
      snapshot = next;
      render();
    });
    nativeTheme.on("updated", render);
    render();
  },
});
