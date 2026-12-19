import { useState } from "react";
import { providerCan } from "@shared/ai/providers";
import type { Chat } from "@shared/chat/types";
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import { useProjects } from "@/features/projects/ui";
import { useChatDefaults, useModelsState, useProviders } from "@/features/ai/ui";
import { effectiveFastMode, fastSupportOf } from "@shared/ai/models";
import {
  fitTaskChatAiValues,
  resolveTaskChatAiValues,
  showsTaskChatAiNote,
  taskChatAiBaseOf,
  taskChatAiChangesOf,
  taskChatAiSummaryOf,
  taskChatAiTargetKey,
  toTaskChatOptionsPatch,
  type TaskChatAiEdit,
  type TaskChatAiValues,
} from "./taskChatAiModel";

/**
 * タスク詳細の全入口で使う「頼むチャットの AI」（新しいチャットなら「新しいチャットの AI」）の選択状態と操作。
 * 新しいチャットならアプリ・プロジェクトの既定から始めて AI・モデル・推論の深さ・ファストモードを選べ、
 * 既存チャットならそのチャットの AI のまま現在値から始めて変更でき、別チャット切替や外部更新へ追従する（権限モードは扱わない）。
 * 欄の開閉と変えた値は、ポップオーバーの外（ボタンの側）で持つので閉じても残り、始めたとき（reset）に閉じて既定に戻す
 */
export function useTaskChatAiOptions({ projectId, chat }: { projectId: number; chat: Chat | null }) {
  const { projectsById } = useProjects();
  const projectProvider = projectsById.get(projectId)?.provider ?? "claude";
  const statuses = useProviders({ active: true }).data;
  const [pickedProvider, setPickedProvider] = useState<ProviderId | null>(null);
  const [open, setOpen] = useState(false);
  const isNew = chat === null;
  const provider: ProviderId = chat ? chat.provider : (pickedProvider ?? projectProvider);

  const defaults = useChatDefaults(isNew ? projectId : undefined, provider);
  const modelState = useModelsState(provider);
  const models = modelState.data ?? [];
  const targetKey = taskChatAiTargetKey(chat?.id ?? null, provider);
  const base = taskChatAiBaseOf(chat, isNew ? defaults : null);

  const [edit, setEdit] = useState<TaskChatAiEdit | null>(null);
  const values = resolveTaskChatAiValues({ key: targetKey, base, edit, models, provider });
  // 変えた項目を比べる元は、既存のチャットのいまの値をモデルに合わせた値（新しいチャットは書き換わるチャットがないので比べない）
  const fittedBase = isNew ? null : fitTaskChatAiValues(base, models, provider);
  const changes = taskChatAiChangesOf(values, fittedBase);
  const currentModel = models.find((m) => m.value === values.model);
  const fastSupport = fastSupportOf(currentModel, modelState.loading, provider);
  const showFastMode = providerCan(provider, "fast_mode") && fastSupport !== "unsupported";
  const fastMode = effectiveFastMode(fastSupport, values.fast_mode);
  const optionsPatch = toTaskChatOptionsPatch(values, fastSupport, provider);
  const summary = taskChatAiSummaryOf({ provider, values, fastMode, models, loadingModels: modelState.loading, changes });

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
    fastMode,
    fastSupport,
    showFastMode,
    optionsPatch,
    /** 欄を開いているか（閉じている間はまとめの 1 行だけを出す） */
    open,
    toggleOpen: () => setOpen((o) => !o),
    /** 閉じた欄のまとめ（AI · モデル · 推論の深さ［· ファストモード］。変えた項目に色を付ける） */
    summary,
    /** 「送るとこのチャットの設定も変わります」を添えるか */
    showNote: showsTaskChatAiNote({ isNew, open, changes }),
    setProvider: (next: ProviderId) => {
      setPickedProvider(next);
      setEdit(null);
    },
    setModel: (next: string | null) => update({ model: next }),
    setEffort: (next: EffortLevel | null) => update({ effort: next }),
    setFastMode: (next: boolean) => update({ fast_mode: next }),
    /** 始めたとき: 選んだ AI と変えた値を捨て、欄を閉じる */
    reset: () => {
      setPickedProvider(null);
      setEdit(null);
      setOpen(false);
    },
  };
}

export type TaskChatAiOptionsState = ReturnType<typeof useTaskChatAiOptions>;
