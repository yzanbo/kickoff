import os from "node:os";
import { app, BrowserWindow, shell } from "electron";
import { expandHomeWith } from "@shared/foundation/path";
import type { IpcHandlers } from "@/foundation/desktop/ipc/register";
import { desktopPlatform } from "@/foundation/desktop/platform/index";
import { existingEntry, existingFile, existingFolder, vscodeFileUrl } from "./openCommands";
import { webLinkOf } from "@shared/foundation/linkTarget";
import { DEFAULT_BROWSER, externalBrowserOfApp } from "@shared/foundation/ipc";

/** https を開く OS の既定のアプリの名前（「Safari」など。.app は外す。分からなければ null） */
const defaultBrowserName = (): string | null => app.getApplicationNameForProtocol("https://").replace(/\.app$/, "").trim() || null;

/** アプリの外で開く（IPC の externalApps）。OS ごとの開き方は platform/ の DesktopPlatform */
export const externalAppHandlers: IpcHandlers["externalApps"] = {
  // 開けなかったときの理由（shell.openPath が返す文）は、画面に返さない
  openPath: async (_e, target) => void (await shell.openPath(target)),
  // Finder で入っているフォルダを開いて選ぶ
  revealPath: (_e, target) => shell.showItemInFolder(target),
  // Finder・ほかのアプリ・入力欄にファイルとして貼れる形でクリップボードに入れる（添付のチップの右クリック）
  copyFile: (_e, target) => desktopPlatform.copyFileToClipboard(existingFile(target)),
  // 呼んだ画面のウィンドウ（別ウィンドウのノートなら、そのウィンドウ）の上に出す。パネルはウィンドウに付くので、ウィンドウが分からなければ出さない
  quickLook: (e, target) => {
    const quickLook = desktopPlatform.quickLook;
    if (!quickLook) throw new Error("この OS ではクイックルックを使えません");
    const window = BrowserWindow.fromWebContents(e.sender);
    if (!window) throw new Error("クイックルックを出すウィンドウが見つかりません");
    quickLook(window, existingEntry(target));
  },
  // macOS のゴミ箱へ（Finder から入れたノートの、別のディスクにあった元。コアは別のプロセスなので、画面がメインに頼む）。ないパスは断り、入れられなければ失敗を返す
  trashPath: (_e, target) => shell.trashItem(existingEntry(target)),
  // VS Code がなければ失敗を返す
  openInVSCode: (_e, target, line) => shell.openExternal(vscodeFileUrl(target, line)),
  // 設定・パネルのターミナルの ▾ で選ぶ
  terminals: () => desktopPlatform.installedTerminals(),
  // 外部のターミナル（選んだアプリ。既定は Terminal.app）で、そのフォルダを開く（アプリの中のターミナルとは別のウィンドウ）。
  // 共通のターミナルはホームフォルダの印（HOME_FOLDER）で届くので展開する
  openTerminal: async (_e, dir, terminal = "terminal") => {
    await desktopPlatform.openTerminal(terminal, existingFolder(expandHomeWith(dir, os.homedir())));
  },
  // 設定の「外部のブラウザ」・パネルのブラウザの ▾ で選ぶ
  browsers: () => desktopPlatform.installedBrowsers(),
  // 外部のブラウザ（既定は Chrome。default は既定のブラウザ）でページを開く。アプリが開けなければ、既定のブラウザで開く（openWebUrl と同じく読み直した形だけを渡す）
  openBrowser: async (_e, url, browser = "chrome") => {
    const target = webLinkOf(url);
    // 既定のブラウザ: ページは OS に任せる。空の新しいタブは、既定のブラウザのアプリが一覧にあればそれで、なければ Safari で開く（about:blank は OS に渡せない）
    if (browser === DEFAULT_BROWSER && target !== null) return void (await shell.openExternal(target));
    const id = browser === DEFAULT_BROWSER ? (externalBrowserOfApp(defaultBrowserName()) ?? "safari") : browser;
    try {
      await desktopPlatform.openBrowser(id, url);
    } catch (e) {
      if (target !== null) await shell.openExternal(target);
      else throw e;
    }
  },
  defaultBrowserName: () => defaultBrowserName(),
  // 既定のブラウザで開く（引数の zod でも確かめるが、開く直前にもう一度読み直し、その形だけを渡す）
  openWebUrl: async (_e, url) => {
    const target = webLinkOf(url);
    if (target === null) throw new Error("http(s) の URL ではありません");
    await shell.openExternal(target);
  },
};
