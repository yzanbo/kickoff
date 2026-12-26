// DB の 1 回だけの詰め直し（foundation/core/db/autoVacuum.ts）の間、メインのウィンドウに出す案内。
// 画面はコアが配るので、コアの用意ができるまで読み込めない。スクリプトも外の読み込みもない 1 枚を data: で出し、用意ができたら本物の画面に替わる（window.ts の openMainWindow）
import { windowBackground } from "./appearance";
import { mainWindow } from "./window";

const TEXT = "データベースの準備をしています（1 回だけ）";

export function preparingHtml(background: string): string {
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Kickoff</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:${background};color:#8a8a8a;font:14px -apple-system,sans-serif;-webkit-app-region:drag}</style>
<body><p role="status">${TEXT}</p></body></html>`;
}

export function showPreparing(): void {
  const win = mainWindow();
  if (!win || win.isDestroyed()) return;
  // 終わる前に本物の画面の読み込みが始まると、こちらは途中でやめになる
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(preparingHtml(windowBackground()))}`).catch(() => {});
}
