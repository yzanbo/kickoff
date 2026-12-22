// メーターの自動圧縮の上限: いまの値・始まる位置・変え方。
// 既存のチャットはチャットの値が正で、選んだらすぐ保存する（送る前の選択 options には入れない）。送る前のチャットは options に持ち、最初の指示と一緒に送る
import { autoCompactPoint } from "@shared/ai/autoCompact";
import { providerCan } from "@shared/ai/providers";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { useModelsState, type ChatOptionsState } from "@/features/ai/ui";
import { addChat, chatsApi } from "@/features/chat/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { autoCompactView, type AutoCompactView } from "./autoCompactView";

export interface AutoCompactState extends AutoCompactView {
  provider: ProviderId;
  /** 上限を選べる AI か（選べなければ欄を出さない） */
  supported: boolean;
  /** 選んでいる量（null = 既定） */
  tokens: number | null;
  /** 選択肢に添える位置の計算に使う、コンテキストの上限（null = 分からない） */
  window: number | null;
  change: (tokens: number | null) => void;
  saving: boolean;
  /** 保存できなかった理由（なければ undefined） */
  error: string | undefined;
}

/** チャットに保存した実測（読んでいなければ null） */
const measuredOf = (chat: Chat | null) =>
  chat?.context_auto_compact_window == null
    ? null
    : { window: chat.context_auto_compact_window, threshold: chat.context_auto_compact_threshold, enabled: chat.context_auto_compact_enabled ?? true };

/** chat は既存のチャット（送る前は null）、options は送る前のチャットの選択 */
export function useAutoCompact(chat: Chat | null, options: ChatOptionsState | undefined): AutoCompactState {
  const action = useAction<"save">();
  const provider = chat?.provider ?? options?.provider ?? "claude";
  const picked = chat ?? options?.options;
  const tokens = picked?.auto_compact_tokens ?? null;
  const model = picked?.model ?? null;
  const window = chat?.context_window ?? null;
  // 一覧の上限で決まる AI のために読む（ほかの AI の一覧には上限がなく、計算でも使わない）
  const models = useModelsState(provider);
  const limit = models.loading ? undefined : (models.data?.find((m) => m.value === model)?.context_window ?? null);
  const point = autoCompactPoint({ provider, tokens, window, model, limit, measured: measuredOf(chat) });
  const change = (next: number | null) => {
    if (chat) void action.run("save", async () => addChat(await chatsApi.setAutoCompact(chat.id, next)));
    else options?.setAutoCompactTokens(next);
  };
  return {
    ...autoCompactView(point, { provider, tokens, window }),
    provider,
    supported: providerCan(provider, "auto_compact_window"),
    tokens,
    window,
    change,
    saving: action.busy !== null,
    error: action.error,
  };
}
