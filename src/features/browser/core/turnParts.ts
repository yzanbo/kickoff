// 埋め込みブラウザが 1 回の実行に足すもの（contributor "browser"）: システムプロンプトの「ブラウザ」の節（300。埋め込みブラウザがあるとき）
import { DEFAULT_BROWSER, EXTERNAL_BROWSERS, type ExternalBrowserSetting } from "@shared/foundation/ipc";
import type { LinkOpenTarget } from "@shared/settings/types";
import type { PromptSection, TurnContributor } from "@/features/chat/core/index";

/** 開き先の設定（設定の「リンクを開く場所」と「外部のブラウザ」） */
export interface BrowserPromptSettings {
  link_open_in: LinkOpenTarget;
  external_browser: ExternalBrowserSetting;
}

/** 外部のブラウザの名前と、シェルで開くコマンド（既定のブラウザは OS に任せる `open <URL>`。ほかは /Applications の名前を `open -a` に渡す） */
function externalBrowserOf(id: ExternalBrowserSetting): { name: string; command: string } {
  const browser = id === DEFAULT_BROWSER ? undefined : EXTERNAL_BROWSERS.find((b) => b.id === id);
  if (!browser) return { name: "「既定のブラウザ」（OS の既定のブラウザ）", command: "`open <URL>`" };
  return { name: `「${browser.label}」`, command: `\`open -a "${browser.app}" <URL>\`` };
}

/** ブラウザのツールの説明を読む前にも、どの AI にも利用者が選んだ開き先（リンクを開く場所と外部のブラウザ）を伝える */
export function browserSection(settings: BrowserPromptSettings): PromptSection {
  const external = externalBrowserOf(settings.external_browser);
  return {
    order: 300,
    heading: `## ブラウザ`,
    lines: [
      settings.link_open_in === "kickoff"
        ? `- ブラウザの既定の開き先は「Kickoff のブラウザ」です。作業中にページを開く・画面を確かめる・操作するときは、kickoff_browser の browser_tabs・browser_open などを優先してください。利用者が別のブラウザや自動テストを指定した場合を除き、外部のブラウザ・Playwright・Chrome DevTools で別のブラウザを起動しないでください。`
        : `- ブラウザの既定の開き先は「外部のブラウザ」です。利用者にページを開くときは、外部のブラウザで開いてください。利用者が「Kickoff のブラウザ」「開いているページ」と指定したときは、kickoff_browser のツールでそのタブを確かめてください。`,
      `- 外部のブラウザは${external.name}です。外部のブラウザで開くときは、シェルで ${external.command} を実行してください。`,
      `- この開き先は指示を送るたびに設定から読み直します。利用者が開き先を指定したときは、その指定を優先してください。`,
    ],
  };
}

/** ブラウザの contributor（開き先は送るたびに設定から読み直す） */
export function browserTurnParts(read: () => BrowserPromptSettings): TurnContributor {
  return { name: "browser", order: 70, contribute: () => ({ promptSections: [browserSection(read())] }) };
}
