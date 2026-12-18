import { useState } from "react";
import { askableProvidersOf, keptCustomPick, sanitizeCustomEffort, type AskPick } from "@shared/ai/askPick";
import type { ProviderStatus } from "@shared/ai/types";
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import { useModelsState } from "@/features/ai/ui/stores/providers";

export interface UseAskPickInput {
  /** 自分で選ぶまで使う AI（頼む欄の AI。ask に対応しない・まだ分からないときは null） */
  defaultProvider: ProviderId | null;
  statuses: readonly ProviderStatus[] | undefined;
}

/**
 * 1 回だけ AI に聞くときの「AI・モデル・推論の深さ・指示」の選択の状態と操作。
 * モデルの一覧はこの hook を描いている間だけ読むので、パネルを開いた時だけ描く使い方もできる
 */
export function useAskPick({ defaultProvider, statuses }: UseAskPickInput) {
  const [pickedProvider, setPickedProvider] = useState<ProviderId | null>(null);
  // 選んだモデル・推論の深さ（選んだときの AI と組で持つ）
  const [customPick, setCustomPick] = useState<AskPick | null>(null);
  const [instruction, setInstruction] = useState("");

  const askableProviders = askableProvidersOf(statuses);
  const provider =
    pickedProvider !== null && askableProviders.includes(pickedProvider)
      ? pickedProvider
      : (defaultProvider ?? askableProviders[0] ?? null);

  // AI が替わったら（自分で選んでいない間は欄の AI に合わせて替わる）、前の AI で選んだモデル・推論の深さは消す（描く中で直す）
  const kept = keptCustomPick(customPick, provider);
  if (kept !== customPick) setCustomPick(kept);
  const model = kept?.model ?? null;
  const modelsState = useModelsState(provider ?? "claude");
  const models = modelsState.data ?? [];
  const effort = sanitizeCustomEffort(kept?.effort ?? null, model, models);

  return {
    askableProviders,
    provider,
    models,
    loadingModels: modelsState.loading,
    model,
    effort,
    instruction,
    pickProvider: (next: ProviderId) => {
      setPickedProvider(next);
      setCustomPick(null);
    },
    pickModel: (next: string | null) => {
      if (provider === null) return;
      setCustomPick({ provider, model: next, effort: sanitizeCustomEffort(effort, next, models) });
    },
    setEffort: (next: EffortLevel | null) => {
      if (provider === null) return;
      setCustomPick({ provider, model, effort: next });
    },
    setInstruction,
    /** いまの選択（選べる AI がなければ null） */
    pick: (): AskPick | null => (provider === null ? null : { provider, model, effort }),
  };
}

export type AskPickState = ReturnType<typeof useAskPick>;
