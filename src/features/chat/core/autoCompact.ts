// チャットの自動圧縮の上限（auto_compact_tokens）の確かめと変更
import { providerCan } from "@shared/ai/providers";
import { NO_COMPACT_MEASURE } from "@shared/chat/contextLimits";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { ChatStoreDeps } from "./stores";

/** 上限を渡せない AI に量を指定していれば 400（黙って既定にすると、効いていないことに気づけない。null と省略は通す） */
export function assertAutoCompactTokens(provider: ProviderId, tokens: number | null | undefined): void {
  if (tokens != null && !providerCan(provider, "auto_compact_window")) throw new Invalid("この AI は、自動圧縮の上限の指定にまだ対応していません");
}

/**
 * チャットの上限を変える（作業中もよい。次の作業から効く）。前の上限で読んだ実測は当てにならないので、同じ更新で消す
 * （いまの作業がこのあとに知らせた実測は、上限が変わっているので残らない = providerEvents.ts の autoCompactMeasured）
 */
export function setAutoCompactTokens(store: Pick<ChatStoreDeps, "chats">, chat: Chat, tokens: number | null): Chat {
  if (chat.archived_at !== null) throw new Conflict("アーカイブ済みのチャットは、自動圧縮の上限を変更できません");
  assertAutoCompactTokens(chat.provider, tokens);
  if (tokens === chat.auto_compact_tokens) return chat;
  return store.chats.update(chat.id, { auto_compact_tokens: tokens, ...NO_COMPACT_MEASURE });
}
