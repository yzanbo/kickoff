// チャットの選択（モデル・推論の深さ・権限モード・ファストモード・ultracode と規模・自動圧縮の上限）の決め方（コアと画面で共通。Node 依存を持ち込まないこと）
import { CHAT_ONLY_INITIAL, type ChatDefaults, type ChatDefaultsPatch, type ChatOptions, type ChatOptionsPatch, type ProviderId, type RunOptionsPatch } from "@shared/settings/types";
import { fitAutoCompactTokens } from "./autoCompact";
import { providerCan } from "./providers";
import type { AppSettings } from "@shared/foundation/contract/settings";

/** 書いてある項目だけを取り出す（undefined の項目は次に優先されるものに従う。推論の深さ・モデルの null は「指定しない」なので残す） */
function written(patch: ChatOptionsPatch | undefined): ChatOptionsPatch {
  return Object.fromEntries(Object.entries(patch ?? {}).filter(([, v]) => v !== undefined));
}

/**
 * 送る指示に添えた選択から、作業ごとの項目だけを取り出す（書いていない項目は書いていないまま）。チャットの行に書き戻す前に通す:
 * 送信待ちに残っていた指示が、あとから専用のルートで変えたチャットの選択を巻き戻さないように
 */
export function pickRunOptions({ model, effort, permission_mode, fast_mode, ultracode, workflow_size }: RunOptionsPatch): RunOptionsPatch {
  return written({ model, effort, permission_mode, fast_mode, ultracode, workflow_size });
}

/** チャットの行から、選択だけをすべて取り出す（チャット欄の初めの値・分岐したチャット・AI の切り替え。項目を足したらここだけを直す） */
export function chatOptionsOf({ model, effort, permission_mode, fast_mode, ultracode, workflow_size, auto_compact_tokens }: ChatOptions): ChatOptions {
  return { model, effort, permission_mode, fast_mode, ultracode, workflow_size, auto_compact_tokens };
}

/** その AI のアプリの既定（設定の provider_chat_defaults。AI ごとに別に持つので、Claude Code のモデルの名前をほかの AI に重ねない） */
export function appChatDefaults(settings: Pick<AppSettings, "provider_chat_defaults">, provider: ProviderId): ChatDefaults {
  return settings.provider_chat_defaults[provider];
}

/** プロジェクトの AI ごとのチャットの既定（ai の表 project_ai_defaults。書いていない項目はアプリのその AI の既定に従う） */
export type ProjectAiDefaults = Partial<Record<ProviderId, ChatDefaultsPatch>>;

/**
 * チャットの選択を決める。その AI のアプリの既定の上に、その AI のプロジェクトの既定 → 送るときの指定の順に、書いてある項目だけを重ねる。
 * 推論の深さの null は「指定しない」（SDK とモデルの既定に任せる）。権限モードはアプリの既定が「毎回確認」。
 * 自動圧縮の上限は、渡せない AI ではいつも null。ultracode と規模は既定を持たず、指定がなければ（使えない AI ではいつも）オフと「既定」
 */
export function resolveChatOptions(settings: Pick<AppSettings, "provider_chat_defaults">, provider: ProviderId, projectDefaults?: ProjectAiDefaults, override?: ChatOptionsPatch): ChatOptions {
  const options = { ...CHAT_ONLY_INITIAL, ...appChatDefaults(settings, provider), ...written(projectDefaults?.[provider]), ...written(override) };
  return { ...options, ...(providerCan(provider, "ultracode") ? {} : CHAT_ONLY_INITIAL), auto_compact_tokens: fitAutoCompactTokens(provider, options.auto_compact_tokens) };
}
