// リンクを開く所の決め方（純粋）: 設定の「リンクを開く場所」・「外部のブラウザ」・⌘・その回の選び（確認の画面・右クリック）・
// Kickoff のブラウザが使えるか（プロジェクトが分かる画面か）・入っているブラウザから、開く所と、選択肢・文言を決める
import { DEFAULT_BROWSER, DEFAULT_BROWSER_LABEL, EXTERNAL_BROWSERS, externalBrowserOf, type ExternalBrowserId, type ExternalBrowserSetting } from "@shared/foundation/ipc";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { afterName } from "@/foundation/ui/lib/format";

/** リンクの出どころ: text = 外から来た文（返答・ノート・GitHub の本文・HTML の文書。確認の画面を出す）/ app = Kickoff が作った URL（確認しない） */
export type LinkOrigin = "text" | "app";

/** Kickoff のブラウザ（見ているプロジェクトのチャット欄に新しいタブ）で開く */
export const KICKOFF_BROWSER = "kickoff" as const;

/** リンクを開く所（Kickoff のブラウザか、外部のブラウザ = 既定のブラウザ・入っているブラウザ） */
export type LinkDestination = typeof KICKOFF_BROWSER | ExternalBrowserSetting;

/** 開く所を決めるのに要る、この画面とこの Mac の様子 */
export interface BrowserEnv {
  /** この Mac に入っているブラウザ（調べる前・Mac のアプリでなければ空） */
  installed: readonly ExternalBrowserId[];
  /** macOS の既定のブラウザの名前（分からなければ null） */
  defaultName: string | null;
  /** Kickoff のブラウザで開けるか（プロジェクトが分かる画面の、Mac のアプリだけ。全プロジェクト・別ウィンドウでは開けない） */
  kickoffAvailable: boolean;
}

/** 開く所を決める設定（「リンクを開く場所」kickoff / browser と「外部のブラウザ」） */
export type LinkOpenSettings = Pick<AppSettings, "link_open_in" | "external_browser">;

/** 外部のブラウザの設定を、開ける所に直す（入っていないブラウザは既定のブラウザ） */
export function externalDestination(setting: ExternalBrowserSetting, installed: readonly ExternalBrowserId[]): ExternalBrowserSetting {
  return setting === DEFAULT_BROWSER || installed.includes(setting) ? setting : DEFAULT_BROWSER;
}

/**
 * いつもの開き先（設定の「リンクを開く場所」。invert（⌘ を押しながら）なら Kickoff のブラウザ ⇔ 外部のブラウザを入れ替える）。
 * Kickoff のブラウザが使えない画面では、どちらでも外部のブラウザ
 */
export function usualDestination(settings: LinkOpenSettings, invert: boolean, env: BrowserEnv): LinkDestination {
  const kickoff = (settings.link_open_in === "kickoff") !== invert;
  return kickoff && env.kickoffAvailable ? KICKOFF_BROWSER : externalDestination(settings.external_browser, env.installed);
}

/** その回に選んだ開き先（確認の画面・右クリック）を、開ける所に直す（Kickoff のブラウザが使えなければ外部のブラウザの設定、入っていないブラウザは既定のブラウザ） */
export function settleDestination(pick: LinkDestination, settings: LinkOpenSettings, env: BrowserEnv): LinkDestination {
  if (pick === KICKOFF_BROWSER) return env.kickoffAvailable ? pick : externalDestination(settings.external_browser, env.installed);
  return externalDestination(pick, env.installed);
}

/** 既定のブラウザの名前（名前が分かれば括弧で添える: 「既定のブラウザ（Safari）」） */
export const defaultBrowserLabel = (defaultName: string | null): string => (defaultName ? `${DEFAULT_BROWSER_LABEL}（${defaultName}）` : DEFAULT_BROWSER_LABEL);

/** 開き先の名前（選ぶ欄の項目。「Kickoff のブラウザ」「既定のブラウザ（Safari）」「Google Chrome」） */
export function destinationLabel(dest: LinkDestination, defaultName: string | null): string {
  if (dest === KICKOFF_BROWSER) return "Kickoff のブラウザ";
  return externalBrowserOf(dest)?.label ?? defaultBrowserLabel(defaultName);
}

/** 「〜で開く」（欧文の名前のあとは空白を入れる: 「Safari で開く」「既定のブラウザ（Safari）で開く」） */
export const openWith = (name: string): string => afterName(name, "で開く");

/** 確認の画面の「開く」のボタン（「Kickoff のブラウザで開く」「既定のブラウザで開く」「Safari で開く」。押し間違えてもどこで開くかが分かるように） */
export function openButtonLabel(dest: LinkDestination): string {
  return openWith(destinationLabel(dest, null));
}

/** 右クリックのメニューの開く項目（「Kickoff のブラウザで開く」「既定のブラウザ（Safari）で開く」「Google Chrome で開く」） */
export const menuItemLabel = (dest: LinkDestination, defaultName: string | null): string => openWith(destinationLabel(dest, defaultName));

/** 選べる開き先の 1 つ（separator: この前に区切りの線を引く。missing: 選んでいるが、この Mac に入っていない） */
export interface DestinationChoice<T extends LinkDestination = LinkDestination> {
  value: T;
  label: string;
  separator: boolean;
  missing: boolean;
}

/**
 * 選べる外部のブラウザ: 既定のブラウザ → 区切り → この Mac に入っているブラウザ（EXTERNAL_BROWSERS の順）。
 * current（設定で選んでいるもの）は入っていなくても残す（消したあとも設定に残り、開くときは既定のブラウザになるため。missing で見分ける）
 */
export function externalChoices(installed: readonly ExternalBrowserId[], defaultName: string | null, current?: ExternalBrowserSetting): DestinationChoice<ExternalBrowserSetting>[] {
  const shown = EXTERNAL_BROWSERS.filter((b) => b.id === current || installed.includes(b.id));
  return [
    { value: DEFAULT_BROWSER, label: defaultBrowserLabel(defaultName), separator: false, missing: false },
    ...shown.map((b, i) => ({ value: b.id, label: b.label, separator: i === 0, missing: !installed.includes(b.id) })),
  ];
}

/**
 * 選べる開き先（確認の画面・右クリック）: Kickoff のブラウザ → 区切り → 既定のブラウザ → 入っているブラウザ。
 * Kickoff のブラウザが使えない画面では Kickoff のブラウザを出さない（そのときは既定のブラウザが先頭で、その前に線は引かない）
 */
export function destinationChoices(env: BrowserEnv): DestinationChoice[] {
  // その回の選びの一覧なので、入っていないブラウザは出さない（区切りは Kickoff のブラウザと外部のブラウザの間の 1 本だけ）
  const external = externalChoices(env.installed, env.defaultName).map((c) => ({ ...c, separator: env.kickoffAvailable && c.value === DEFAULT_BROWSER }));
  return env.kickoffAvailable ? [{ value: KICKOFF_BROWSER, label: destinationLabel(KICKOFF_BROWSER, null), separator: false, missing: false }, ...external] : external;
}

/** 外部のブラウザの短い名前（ボタン・メニューの「〜で開く」に添える。既定のブラウザは名前が分かればその名前: 「Safari」「既定のブラウザ」） */
export const externalBrowserName = (id: ExternalBrowserSetting, defaultName: string | null): string =>
  externalBrowserOf(id)?.label ?? defaultName ?? DEFAULT_BROWSER_LABEL;
