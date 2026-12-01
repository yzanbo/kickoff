// アプリの外で開くときのアプリ（外部のターミナル・ブラウザ）。画面の設定の選択肢と、IPC の引数の範囲に使う

/** 外部のターミナルとして開けるアプリ（id は画面の設定に保存する。app は /Applications の中の名前。開き方はメインプロセスの app/openCommands.ts） */
export const EXTERNAL_TERMINALS = [
  { id: "terminal", label: "ターミナル（Terminal.app）", app: "Terminal" },
  { id: "ghostty", label: "Ghostty", app: "Ghostty" },
  { id: "iterm", label: "iTerm2", app: "iTerm" },
  { id: "warp", label: "Warp", app: "Warp" },
  { id: "wezterm", label: "WezTerm", app: "WezTerm" },
  { id: "alacritty", label: "Alacritty", app: "Alacritty" },
  { id: "kitty", label: "kitty", app: "kitty" },
] as const;
export type ExternalTerminalId = (typeof EXTERNAL_TERMINALS)[number]["id"];

/** 外部のブラウザとして開けるアプリ（id は画面の設定に保存する。app は /Applications の中の名前。開き方はメインプロセスの app/openCommands.ts。Safari はいつも入っている） */
export const EXTERNAL_BROWSERS = [
  { id: "chrome", label: "Google Chrome", app: "Google Chrome" },
  { id: "safari", label: "Safari", app: "Safari" },
  { id: "arc", label: "Arc", app: "Arc" },
  { id: "firefox", label: "Firefox", app: "Firefox" },
  { id: "edge", label: "Microsoft Edge", app: "Microsoft Edge" },
  { id: "brave", label: "Brave", app: "Brave Browser" },
  { id: "vivaldi", label: "Vivaldi", app: "Vivaldi" },
] as const;
export type ExternalBrowserId = (typeof EXTERNAL_BROWSERS)[number]["id"];

/** 設定の「外部のブラウザ」で既定のブラウザ（macOS の既定。EXTERNAL_BROWSERS にはない）を選んだ値 */
export const DEFAULT_BROWSER = "default" as const;
/** 設定の「外部のブラウザ」の値（既定のブラウザか、EXTERNAL_BROWSERS の id） */
export type ExternalBrowserSetting = typeof DEFAULT_BROWSER | ExternalBrowserId;
export const EXTERNAL_BROWSER_SETTINGS: ExternalBrowserSetting[] = [DEFAULT_BROWSER, ...EXTERNAL_BROWSERS.map((b) => b.id)];
/** 既定のブラウザの名前（設定の欄・確認の画面・右クリック・AI への指示で同じ言葉にする） */
export const DEFAULT_BROWSER_LABEL = "既定のブラウザ";

/** 外部のブラウザの設定の値から EXTERNAL_BROWSERS の項目を引く（既定のブラウザは一覧にないので null） */
export const externalBrowserOf = (id: ExternalBrowserSetting): (typeof EXTERNAL_BROWSERS)[number] | null =>
  id === DEFAULT_BROWSER ? null : (EXTERNAL_BROWSERS.find((b) => b.id === id) ?? null);

/** アプリの名前（/Applications の中の名前。既定のブラウザの名前など）から EXTERNAL_BROWSERS の id を引く（一覧になければ null） */
export const externalBrowserOfApp = (name: string | null): ExternalBrowserId | null => EXTERNAL_BROWSERS.find((b) => b.app === name)?.id ?? null;
