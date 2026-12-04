// アプリの外で開く関数（window.kickoff.externalApps を触るのはここだけ。Mac のアプリでなければ開かない）
import type { ExternalBrowserId, ExternalBrowserSetting, ExternalTerminalId } from "@shared/foundation/ipc";
import { IS_MAC } from "@/foundation/ui/lib/keys";

/** 外で開く先 */
export type ExternalTarget =
  /** 既定のアプリ（フォルダは Finder） */
  | { kind: "path"; path: string }
  /** Finder で表示（入っているフォルダを開いて選ぶ） */
  | { kind: "reveal"; path: string }
  /** クイックルックのパネルで見る（呼んだウィンドウの上に出す。macOS だけ） */
  | { kind: "quickLook"; path: string }
  /** VS Code（line があればその行へ） */
  | { kind: "vscode"; path: string; line?: number }
  /** 外部のターミナルでフォルダを開く（app を省くと Terminal.app） */
  | { kind: "terminal"; dir: string; app?: ExternalTerminalId }
  /** 外部のブラウザでページを開く（url がなければ空の新しいタブ。app を省くと Chrome。default は既定のブラウザ。開けなければメインが既定のブラウザで開く） */
  | { kind: "browser"; url?: string; app?: ExternalBrowserSetting };

/** 外で開けるか（Mac のアプリのときだけ。ブラウザで開いた画面では開けない） */
export const canOpenExternal = (): boolean => Boolean(window.kickoff);

/** クイックルックで見られるか（Mac のアプリのときだけ。パネルは macOS にしかないので、ほかの OS ではボタンを出さない） */
export const canQuickLook = (): boolean => canOpenExternal() && IS_MAC;

/** 外で開く。Mac のアプリでなければ開かずに false（開けなかったときの失敗はそのまま投げる） */
export async function openExternal(target: ExternalTarget): Promise<boolean> {
  const apps = window.kickoff?.externalApps;
  if (!apps) return false;
  if (target.kind === "path") await apps.openPath(target.path);
  else if (target.kind === "reveal") await apps.revealPath(target.path);
  else if (target.kind === "quickLook") await apps.quickLook(target.path);
  else if (target.kind === "vscode") await apps.openInVSCode(target.path, target.line);
  else if (target.kind === "terminal") await apps.openTerminal(target.dir, target.app);
  else await apps.openBrowser(target.url, target.app);
  return true;
}

/**
 * ファイルをクリップボードに入れる（Finder・ほかのアプリ・入力欄にファイルとして貼れる形）。書くのはメイン（画面のクリップボードはファイルを書けない）。
 * Mac のアプリでなければ書かずに false（ないファイルなどで書けなかったときの失敗はそのまま投げる）
 */
export async function copyFileToClipboard(path: string): Promise<boolean> {
  const apps = window.kickoff?.externalApps;
  if (!apps) return false;
  await apps.copyFile(path);
  return true;
}

/**
 * ファイル・フォルダを macOS のゴミ箱へ入れる（Finder の「ゴミ箱に入れる」と同じで、Finder から戻せる。入れるのはメイン）。
 * Mac のアプリでなければ入れずに false（ないパス・読み取り専用の場所などで入れられなかったときの失敗はそのまま投げる）
 */
export async function moveToMacTrash(path: string): Promise<boolean> {
  const apps = window.kickoff?.externalApps;
  if (!apps) return false;
  await apps.trashPath(path);
  return true;
}

/** この Mac に入っている外部のターミナル（Mac のアプリでなければ undefined） */
export const installedTerminals = (): Promise<ExternalTerminalId[]> | undefined => window.kickoff?.externalApps.terminals();

/** この Mac に入っている外部のブラウザ（Mac のアプリでなければ undefined） */
export const installedBrowsers = (): Promise<ExternalBrowserId[]> | undefined => window.kickoff?.externalApps.browsers();

/** macOS の既定のブラウザの名前（Mac のアプリでなければ undefined。分からなければ null） */
export const defaultBrowserName = (): Promise<string | null> | undefined => window.kickoff?.externalApps.defaultBrowserName();

/**
 * 外部のブラウザ（app。default は既定のブラウザ）で http(s) のページを開く（確かめは出さない。リンクを開く入口 linkOpen.ts の openLink と「外部で開く」のボタンが呼ぶ）。
 * Mac のアプリではメインの IPC（openBrowser。メインが URL を読み直し、選んだブラウザで開けなければ既定のブラウザ）で開く。
 * Mac のアプリでなければ（ブラウザで開いた画面）、ブラウザの新しいタブ（開き元を渡さない）
 */
export async function openInBrowserApp(url: string, app: ExternalBrowserSetting): Promise<void> {
  if (!(await openExternal({ kind: "browser", url, app }))) window.open(url, "_blank", "noopener,noreferrer");
}
