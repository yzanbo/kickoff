// もうすぐ消えるチャットの機能のコアの入口
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { ExpiryKeeper, type ExpiryChatApi } from "./keeper";
import { chatExpiryRoutes } from "./routes";

export { clearExpiryNotices } from "./db/notices";

/** 30 日動いていないチャットを一覧に出し、ゴミ箱に入れる */
export function createChatExpiry(k: Kernel, deps: { chat: ExpiryChatApi }): CoreFeature<null> {
  const keeper = new ExpiryKeeper(k, deps.chat);
  return { name: "chatExpiry", api: null, routes: [chatExpiryRoutes(keeper)], start: () => keeper.start(), stop: () => keeper.stop() };
}
