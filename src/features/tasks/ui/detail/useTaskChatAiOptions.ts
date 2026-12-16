import { useState } from "react";
import { providerCan } from "@shared/ai/providers";
import type { Chat } from "@shared/chat/types";
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import { useProjects } from "@/features/projects/ui";
import { fastSupportOf, useChatDefaults, useModelsState, useProviders } from "@/features/ai/ui";
import {
  resolveTaskChatAiValues,
  taskChatAiBaseOf,
  taskChatAiTargetKey,
  toTaskChatOptionsPatch,
  type TaskChatAiEdit,
  type TaskChatAiValues,
} from "./taskChatAiModel";

/**
 * タスク詳細の全入口で使う「作業するチャットの AI」選択状態と操作。
 * 新しいチャットならアプリ・プロジェクトの既定から始めて AI・モデル・推論の深さ・ファストモードを選べ、
 * 既存チャットならそのチャットの AI のまま現在値から始めて変更でき、別チャット切替や外部更新へ追従する（権限モードは扱わない）
 */
export function useTaskChatAiOptions({ projectId, chat }: { projectId: number; chat: Chat | null }) {
  const { projectsById } = useProjects();
  const projectProvider = projectsById.get(projectId)?.provider ?? "claude";
  const statuses = useProviders({ active: true }).data;
  const [pickedProvider, setPickedProvider] = useState<ProviderId | null>(null);
  const isNew = chat === null;
  const provider: ProviderId = chat ? chat.provider : (pickedProvider ?? projectProvider);

  const defaults = useChatDefaults(isNew ? projectId : undefined, provider);
  const modelState = useModelsState(provider);
  const models = modelState.data ?? [];
  const targetKey = taskChatAiTargetKey(chat?.id ?? null, provider);
  const base = taskChatAiBaseOf(chat, isNew ? defaults : null);

  const [edit, setEdit] = useState<TaskChatAiEdit | null>(null);
  const values = resolveTaskChatAiValues({ key: targetKey, base, edit, models, provider });
  const currentModel = models.find((m) => m.value === values.model);
  const fastSupport = fastSupportOf(currentModel, modelState.loading, provider);
  const showFastMode = providerCan(provider, "fast_mode") && fastSupport !== "unsupported";
  const effectiveFastMode = fastSupport === "supported" && values.fast_mode;
  const optionsPatch = toTaskChatOptionsPatch(values, fastSupport, provider);

  const update = (patch: Partial<TaskChatAiValues>) => {
    setEdit({ key: targetKey, base, value: { ...values, ...patch } });
  };

  return {
    isNew,
    provider,
    statuses,
    models,
    loadingModels: modelState.loading,
    currentModel,
    model: values.model,
    effort: values.effort,
    fastMode: effectiveFastMode,
    fastSupport,
    showFastMode,
    optionsPatch,
    setProvider: (next: ProviderId) => {
      setPickedProvider(next);
      setEdit(null);
    },
    setModel: (next: string | null) => update({ model: next }),
    setEffort: (next: EffortLevel | null) => update({ effort: next }),
    setFastMode: (next: boolean) => update({ fast_mode: next }),
    reset: () => {
      setPickedProvider(null);
      setEdit(null);
    },
  };
}

export type TaskChatAiOptionsState = ReturnType<typeof useTaskChatAiOptions>;
