// チャットの自動圧縮の上限（auto_compact_tokens）の確かめ
import { providerCan } from "@shared/ai/providers";
import type { ProviderId } from "@shared/settings/types";
import { Invalid } from "@/foundation/core/errors";

/** 上限を渡せない AI に量を指定していれば 400（黙って既定にすると、効いていないことに気づけない。null と省略は通す） */
export function assertAutoCompactTokens(provider: ProviderId, tokens: number | null | undefined): void {
  if (tokens != null && !providerCan(provider, "auto_compact_window")) throw new Invalid("この AI は、自動圧縮の上限の指定にまだ対応していません");
}
