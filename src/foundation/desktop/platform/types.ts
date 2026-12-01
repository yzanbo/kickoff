// メインプロセスの OS ごとに違う処理の口（デスクトップのアプリだけで使うもの。コアと共通のものは core/platform の HostPlatform）
import type { ExternalBrowserId, ExternalTerminalId } from "@shared/foundation/ipc";

/** メインプロセスの OS ごとに違う処理 */
export interface DesktopPlatform {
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
  /** コマンドが、開発中の Electron のアプリのメインプロセスか（終わるときに子の Electron を先に止めるため。Helper は含まない） */
  isDevElectronMain: (command: string) => boolean;
  /** アプリを隠し、前をほかのアプリに譲る（終了の片付けの間。Dock のアイコンは残す） */
  hideApp: () => void;
}
