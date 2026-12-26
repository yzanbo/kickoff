// 埋め込みブラウザの機能のコアの入口（ほかの機能はここだけを読む）
import type { BrowserControl } from "@shared/browser/control";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi } from "@/features/chat/core/index";
import type { StorageApi } from "@/features/storage/core/index";
import { browserStorageSource } from "./storageSource";
import { browserToolGroup } from "./tools";
import { browserTurnParts } from "./turnParts";

export { browserToolGroup } from "./tools";
export { browserTurnParts } from "./turnParts";
export type { BrowserPromptSettings } from "./turnParts";

export interface BrowserEnv {
  control?: BrowserControl;
  /** 埋め込みブラウザのキャッシュを消す（ログインは残す） */
  clearCache?: () => Promise<void>;
}

/**
 * 埋め込みブラウザの操作（デスクトップアプリのメインプロセスが渡す。なければ AI にブラウザのツールも「ブラウザ」の節も出さない）。
 * チャットごとに最後に使ったタブを覚え、消したチャットの分は捨てる
 */
export function createBrowser(k: Kernel, deps: { storage: StorageApi; chat: Pick<ChatApi, "addTurnContributor" | "onForget"> }, env: BrowserEnv): CoreFeature<BrowserControl | undefined> {
  deps.storage.register(browserStorageSource(k.paths.dataDir, env.clearCache ?? null));
  const { control } = env;
  if (!control) return { name: "browser", api: undefined, aiTools: [] };
  const lastTabs = new Map<number, number>();
  deps.chat.onForget((chatId) => void lastTabs.delete(chatId));
  deps.chat.addTurnContributor(browserTurnParts(() => k.settings.get()));
  return { name: "browser", api: control, aiTools: [browserToolGroup(control, lastTabs)] };
}
