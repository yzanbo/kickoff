// メインプロセスの OS ごとに違う処理の API（デスクトップのアプリだけで使うもの。コアと共通のものは core/platform の HostPlatform）
import type { BrowserWindow } from "electron";
import type { ExternalBrowserId, ExternalTerminalId } from "@shared/foundation/ipc";

/** アプリの Dock のアイコン（⌘Tab にも出る）の出し入れ */
export interface AppDock {
  isVisible(): boolean;
  /** 出す（出し終わったら解決） */
  show(): Promise<void>;
  hide(): void;
}

/** メインプロセスの OS ごとに違う処理 */
export interface DesktopPlatform {
  /** Dock の出し入れ（ウィンドウを閉じきったら消し、開いたら戻す。Dock のない OS は null） */
  dock: AppDock | null;
  /** 入っている外部のターミナル */
  installedTerminals: () => ExternalTerminalId[];
  /** 外部のターミナルでフォルダを開く */
  openTerminal: (id: ExternalTerminalId, dir: string) => Promise<void>;
  /** 入っている外部のブラウザ */
  installedBrowsers: () => ExternalBrowserId[];
  /** 外部のブラウザでページを開く（url がなければ空の新しいタブ。開けなければ失敗） */
  openBrowser: (id: ExternalBrowserId, url?: string) => Promise<void>;
  /** ファイルをクリップボードに入れる（Finder・ほかのアプリにファイルとして貼れる形。file はいまあるファイルの絶対パス） */
  copyFileToClipboard: (file: string) => Promise<void>;
  /** ファイルをクイックルックのパネルで見る（window の上に出す。file はいまある物の絶対パス。パネルのない OS は null） */
  quickLook: ((window: Pick<BrowserWindow, "previewFile">, file: string) => void) | null;
  /** コマンドが、開発中の Electron のアプリのメインプロセスか（終わるときに子の Electron を先に止めるため。Helper は含まない） */
  isDevElectronMain: (command: string) => boolean;
  /** アプリを隠し、前をほかのアプリに譲る（終了の片付けの間。Dock のアイコンは残す） */
  hideApp: () => void;
}
