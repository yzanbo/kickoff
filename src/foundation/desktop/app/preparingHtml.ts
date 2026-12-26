// DB の詰め直しの間に出す案内の中身と、出してよいかの見分け（Electron に依らない。出すのは preparingPage.ts）
const TEXT = "データベースの準備をしています（1 回だけ）";

export function preparingHtml(background: string): string {
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Kickoff</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:${background};color:#8a8a8a;font:14px -apple-system,sans-serif;-webkit-app-region:drag}</style>
<body><p role="status">${TEXT}</p></body></html>`;
}

/** 案内を出してよいか。まだ何も読み込んでいないウィンドウ（案内の途中も）だけ。コアを作り直したときは、本物の画面を案内に替えると戻す人がいない */
export const awaitsPage = (url: string): boolean => url === "" || url.startsWith("data:");
