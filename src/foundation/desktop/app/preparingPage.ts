// DB の 1 回だけの詰め直し（foundation/core/db/autoVacuum.ts）の間、メインのウィンドウに出す案内。
// 画面はコアが配るので、コアの用意ができるまで読み込めない。スクリプトも外の読み込みもない 1 枚を data: で出し、用意ができたら本物の画面に替わる（window.ts の openMainWindow）
import { windowBackground } from "./appearance";
import { awaitsPage, preparingHtml } from "./preparingHtml";
import { mainWindow } from "./window";

export function showPreparing(): void {
  const win = mainWindow();
  if (!win || win.isDestroyed() || !awaitsPage(win.webContents.getURL())) return;
  // 終わる前に本物の画面の読み込みが始まると、こちらは途中でやめになる
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(preparingHtml(windowBackground()))}`).catch(() => {});
}
