// ウィンドウの位置と大きさを <userData>/window-bounds.json に覚える殻（Electron）。覚え方は windowBoundsStore.ts、置き方は windowPlacement.ts。
// メインは localStorage を読めないので、appearance.json と同じく userData に小さな JSON を置く（最初にウィンドウを開くときに 1 回読む）
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { app, screen, type BrowserWindow } from "electron";
import { systemClock } from "@/foundation/core/clock";
import { createWindowBoundsStore, type WindowBoundsStore, type WindowSnapshot } from "./windowBoundsStore";
import { displayAreaFor, type Rect } from "./windowPlacement";

const FILE = "window-bounds.json";

let store: WindowBoundsStore | undefined;
/** 開いているウィンドウごとの「いまの様子を覚える」手（終了の前に呼び直す） */
const rememberers = new Set<() => void>();

/** 覚えているウィンドウの位置と大きさ（最初に使うときにファイルから読む。userData を決めたあと = 起動の準備のあとに使う） */
export function windowBounds(): WindowBoundsStore {
  if (store) return store;
  const file = path.join(app.getPath("userData"), FILE);
  store = createWindowBoundsStore({
    read: () => {
      try {
        return readFileSync(file, "utf8");
      } catch {
        return null;
      }
    },
    // 書きかけで落ちても壊れた中身を残さないよう、隣に書いてから置き換える。小さいので同期で書く
    // （閉じる・終了の直前に書き切るため。終了は reallyExit で後片付けを飛ばすので、非同期の書き込みは終わらないことがある）
    write: (text) => {
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, file);
    },
    clock: systemClock,
  });
  return store;
}

/**
 * ウィンドウの様子を覚える手を登録し、動かし終えた・大きさを変え終えたときに呼び、閉じるときは呼んでから書き切る（閉じたら外す）。
 * macOS の resized は手で変え終えたときだけ来て、プログラムや OS の並べ替えで変わったときは来ないので、終了の前にも呼び直す
 */
export function trackWindowBounds(win: BrowserWindow, remember: () => void) {
  rememberers.add(remember);
  win.on("moved", remember);
  win.on("resized", remember);
  win.on("close", () => {
    remember();
    windowBounds().flush();
  });
  win.once("closed", () => rememberers.delete(remember));
}

/** ウィンドウを隠して待つ間は、隠す・フルスクリーンから出るで変わった様子を覚えない（先に、いまの様子を書き切る）。返した関数で、また覚え始める */
export function pauseWindowBounds(): () => void {
  for (const remember of rememberers) remember();
  windowBounds().pause(true);
  return () => windowBounds().pause(false);
}

/** 終了の片付けに入った: 開いているウィンドウのいまの様子を覚え直して書き切り、隠す・閉じるで変わった様子は覚えない（まだウィンドウを開いていなければ何もしない） */
export function finishWindowBounds() {
  if (!store) return;
  for (const remember of rememberers) remember();
  store.finish();
}

/** 覚えた位置のウィンドウを開く画面の作業領域（いちばん重なる画面、どこにも重ならなければいちばん近い画面） */
export function screenAreaFor(rect: Rect): Rect {
  return displayAreaFor(rect, screen.getAllDisplays().map((d) => d.workArea)) ?? screen.getPrimaryDisplay().workArea;
}

/** いまのウィンドウの様子（覚える値を決めるため） */
export function snapshotOf(win: BrowserWindow): WindowSnapshot {
  return {
    bounds: win.getBounds(),
    normalBounds: win.getNormalBounds(),
    maximized: win.isMaximized(),
    fullScreen: win.isFullScreen(),
    minimized: win.isMinimized(),
  };
}
