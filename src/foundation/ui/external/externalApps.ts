// アプリの外で開く（外部のターミナル: Terminal.app・Ghostty など / 外部のブラウザ: 既定のブラウザ・Chrome・Safari・Arc など）。
// 選んでいるアプリはどの部品にもすぐ伝わり（ターミナルは画面の保存 useSetting、ブラウザはコアの設定 external_browser）、この Mac に入っているアプリはアプリ全体で 1 回だけ調べる
import { DEFAULT_BROWSER, EXTERNAL_BROWSERS, EXTERNAL_TERMINALS, type ExternalBrowserId, type ExternalBrowserSetting, type ExternalTerminalId } from "@shared/foundation/ipc";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { applySettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { defaultBrowserName, installedBrowsers as listBrowsers, installedTerminals as listTerminals, openExternal, openInBrowserApp } from "./native";
import { storage as externalStorage } from "./storage";
import { defaultBrowserLabel, externalDestination, openWith } from "./linkDestination";

/** 外部のターミナルの表示名 */
export const terminalLabel = (id: ExternalTerminalId) => EXTERNAL_TERMINALS.find((t) => t.id === id)?.label ?? id;
/** アプリの短い名前（メニューの「外部で開く」に添える。Terminal・Google Chrome など） */
const appName = (list: readonly { id: string; app: string }[], id: string) => list.find((a) => a.id === id)?.app ?? id;

// この Mac に入っているアプリ（アプリ全体で 1 回だけ調べる。調べられなければ、次に使うときに調べ直す。デスクトップアプリでなければ既定のものだけ）
const installedTerminals = createStore({ load: async (): Promise<ExternalTerminalId[]> => (await listTerminals()) ?? ["terminal"] });
// ブラウザは、入っているものと既定のブラウザの名前を一緒に調べる（Mac のアプリでなければ、どちらも分からない = 空と null）
export const browserApps = createStore({
  load: async (): Promise<{ installed: ExternalBrowserId[]; defaultName: string | null }> => {
    const [installed, defaultName] = await Promise.all([listBrowsers(), defaultBrowserName()]);
    return { installed: installed ?? [], defaultName: defaultName ?? null };
  },
});

/** 一覧のうち、入っているもの（選んでいるものは、入っていなくても出す。missing で見分ける） */
function choicesOf<T extends string>(all: readonly { id: T }[], installed: readonly T[] | undefined, current: T, label: (id: T) => string) {
  return all
    .filter((a) => a.id === current || (installed ?? [current]).includes(a.id))
    .map((a) => ({ id: a.id, label: label(a.id), missing: installed !== undefined && !installed.includes(a.id) }));
}

/**
 * 選んでいる外部のターミナル（設定の「ターミナル」・パネルのターミナルの ▾ で選ぶ）と、そのアプリでフォルダを開く関数・選べるアプリ。
 * 開けなければお知らせで出す
 */
export function useExternalTerminal() {
  const [terminal, setTerminal] = useSetting(externalStorage.settings.terminal);
  const installed = useStore(installedTerminals);
  const open = (dir: string, app: ExternalTerminalId = terminal) =>
    void openExternal({ kind: "terminal", dir, app }).catch(reportFailure("ターミナルを開けませんでした"));
  return {
    terminal,
    setTerminal,
    label: terminalLabel(terminal),
    app: appName(EXTERNAL_TERMINALS, terminal),
    open,
    choices: choicesOf(EXTERNAL_TERMINALS, installed.data, terminal, terminalLabel),
  };
}

/** 外部のブラウザの設定の名前（「既定のブラウザ（Safari）」「Google Chrome」） */
const browserSettingLabel = (id: ExternalBrowserSetting, defaultName: string | null) =>
  id === DEFAULT_BROWSER ? defaultBrowserLabel(defaultName) : (EXTERNAL_BROWSERS.find((b) => b.id === id)?.label ?? id);

/**
 * 選んでいる外部のブラウザ（コアの設定 external_browser。設定の「外部のブラウザ」・パネルのブラウザの ▾ で選ぶ。初めは既定のブラウザ）と、
 * そのブラウザでページを開く関数（「外部で開く」のボタン。設定の「リンクを開く場所」によらず、いつも外部のブラウザ）・選べるブラウザ。
 * url がなければ空の新しいタブ。入っていないブラウザを選んでいたら既定のブラウザで開く。開けなければお知らせで出す
 */
export function useExternalBrowser() {
  const browser = useAppSettings().data?.external_browser ?? DEFAULT_BROWSER;
  const apps = useStore(browserApps).data;
  const defaultName = apps?.defaultName ?? null;
  const target = (app: ExternalBrowserSetting) => (apps ? externalDestination(app, apps.installed) : app);
  const open = (url?: string, app: ExternalBrowserSetting = browser) => {
    const task = url === undefined ? openExternal({ kind: "browser", app: target(app) }) : openInBrowserApp(url, target(app));
    void task.catch(reportFailure("ブラウザを開けませんでした"));
  };
  // 名前だけ（ボタン・メニューの「〜で開く」に添える。既定のブラウザは名前が分かればその名前）
  const name = browser === DEFAULT_BROWSER ? (defaultName ?? "既定のブラウザ") : browserSettingLabel(browser, defaultName);
  const installed = apps?.installed;
  return {
    browser,
    setBrowser: (next: ExternalBrowserSetting) => applySettings({ external_browser: next }),
    label: browserSettingLabel(browser, defaultName),
    name,
    /** ボタンの名前（「Safari で開く」「既定のブラウザで開く」） */
    openLabel: openWith(name),
    open,
    /** 既定のブラウザ → この Mac に入っているブラウザ（選んでいるものは、入っていなくても出す。missing で見分ける） */
    choices: [
      { id: DEFAULT_BROWSER as ExternalBrowserSetting, label: defaultBrowserLabel(defaultName), missing: false },
      ...choicesOf<ExternalBrowserSetting>(EXTERNAL_BROWSERS, installed, browser, (id) => browserSettingLabel(id, defaultName)),
    ],
  };
}
