// リンクを開く先と、確認を省くドメインの設定
import { setting, type SettingTable } from "@shared/foundation/contract/settings";
import type { LinkOpenTarget } from "@shared/settings/types";
import type { ExternalBrowserSetting } from "@shared/foundation/ipc";

export const remoteImageSettings = {
  /** Kickoff の中のリンクを開く場所（既定は Kickoff のブラウザ。browser は下の external_browser） */
  link_open_in: setting<LinkOpenTarget>({ default: "kickoff" }),
  /** 外部のブラウザ（リンクを外で開くときと「外部で開く」のボタン。既定は macOS の既定のブラウザ。AI への指示でも使うので、ウィンドウごとでなくコアに持つ） */
  external_browser: setting<ExternalBrowserSetting>({ default: "default" }),
  /** 外部リンクを開く前の確認で「今後確認しない」にしたドメイン（小文字。アプリ全体で使う。警告に当たるリンクはこの一覧にあっても確かめる） */
  trusted_link_domains: setting<string[]>({ default: [] }),
} as const satisfies SettingTable;
