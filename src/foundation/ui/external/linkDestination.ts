// リンクを開く所の決め方（純粋）: 設定の「リンクを開く場所」・「外部のブラウザ」・⌘・その回の選び（確認の画面・右クリック）・
// Kickoff のブラウザが使えるか（プロジェクトが分かる画面か）・入っているブラウザから、開く所と、選択肢・文言を決める
import { DEFAULT_BROWSER, EXTERNAL_BROWSERS, type ExternalBrowserId, type ExternalBrowserSetting } from "@shared/foundation/ipc";
import type { AppSettings } from "@shared/foundation/contract/settings";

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

const browserName = (id: ExternalBrowserId): string => EXTERNAL_BROWSERS.find((b) => b.id === id)?.label ?? id;

/** 既定のブラウザの名前（名前が分かれば括弧で添える: 「既定のブラウザ（Safari）」） */
export const defaultBrowserLabel = (defaultName: string | null): string => (defaultName ? `既定のブラウザ（${defaultName}）` : "既定のブラウザ");

/** 開き先の名前（選ぶ欄の項目。「Kickoff のブラウザ」「既定のブラウザ（Safari）」「Google Chrome」） */
export function destinationLabel(dest: LinkDestination, defaultName: string | null): string {
  if (dest === KICKOFF_BROWSER) return "Kickoff のブラウザ";
  return dest === DEFAULT_BROWSER ? defaultBrowserLabel(defaultName) : browserName(dest);
}

/** 「〜で開く」（欧文の名前のあとは空白を入れる: 「Safari で開く」「既定のブラウザ（Safari）で開く」） */
export const openWith = (name: string): string => (/[A-Za-z]$/.test(name) ? `${name} で開く` : `${name}で開く`);

/** 確認の画面の「開く」のボタン（「Kickoff のブラウザで開く」「既定のブラウザで開く」「Safari で開く」。押し間違えてもどこで開くかが分かるように） */
export function openButtonLabel(dest: LinkDestination): string {
  return openWith(destinationLabel(dest, null));
}

/** 右クリックのメニューの開く項目（「Kickoff のブラウザで開く」「既定のブラウザ（Safari）で開く」「Google Chrome で開く」） */
export const menuItemLabel = (dest: LinkDestination, defaultName: string | null): string => openWith(destinationLabel(dest, defaultName));

/** 選べる開き先の 1 つ（separator: この前に区切りの線を引く） */
export interface DestinationChoice {
  value: LinkDestination;
  label: string;
  separator: boolean;
}

/**
 * 選べる開き先（確認の画面・右クリック）: Kickoff のブラウザ → 区切り → 既定のブラウザ → この Mac に入っているブラウザ（EXTERNAL_BROWSERS の順）。
 * Kickoff のブラウザが使えない画面では Kickoff のブラウザを出さない
 */
export function destinationChoices(env: BrowserEnv): DestinationChoice[] {
  const external: LinkDestination[] = [DEFAULT_BROWSER, ...EXTERNAL_BROWSERS.filter((b) => env.installed.includes(b.id)).map((b) => b.id)];
  const all: LinkDestination[] = env.kickoffAvailable ? [KICKOFF_BROWSER, ...external] : external;
  return all.map((value) => ({ value, label: destinationLabel(value, env.defaultName), separator: env.kickoffAvailable && value === DEFAULT_BROWSER }));
}
