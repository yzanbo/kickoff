import { useRef, useState } from "react";
import { askableProvidersOf, keptCustomPick, sanitizeCustomEffort, type AskPick } from "@shared/ai/askPick";
import { providerCan } from "@shared/ai/providers";
import type { ProviderStatus } from "@shared/ai/types";
import { errorMessage } from "@shared/foundation/errors";
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import {
  applyTaskBranchPrefix,
  DEFAULT_TASK_BRANCH_SETTINGS,
  joinTaskBranch,
  type TaskBranchPrefixChoice,
  type TaskBranchSettings,
} from "@shared/tasks/branches";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { showToast } from "@/foundation/ui/kit/toast";
import { useAskDefault, useModels, useModelsState } from "@/features/ai/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { useTaskBranchSettings } from "@/features/tasks/ui/stores";
import {
  applySuggestedBranch,
  askDefaultLabelOf,
  initialBranchParts,
  shouldApplyBranchSuggestion,
} from "./branchSuggestModel";

export interface UseBranchSuggestInput {
  projectId: number;
  taskNumber: number;
  usedBranches: readonly (string | null)[];
  /** 1 プッシュ提案で使う AI（ask 非対応・未読込時は null） */
  onePushProvider: ProviderId | null;
  statuses: readonly ProviderStatus[] | undefined;
  /** 共通プロジェクトのときはプロジェクト設定の読み込み・表示を抑止する */
  common: boolean;
}

/**
 * タスク詳細「新しいワークツリー」欄の接頭辞・1 プッシュ提案・［∨］詳細設定の状態と操作。
 * 手入力変更時は開いているタスクのみに適用し、待機中に手入力や固定設定が変わった場合は古い提案応答を破棄する
 */
export function useBranchSuggest({
  projectId,
  taskNumber,
  usedBranches,
  onePushProvider,
  statuses,
  common,
}: UseBranchSuggestInput) {
  const settingsState = useTaskBranchSettings(common ? undefined : projectId);
  const projectSettings = settingsState.data ?? DEFAULT_TASK_BRANCH_SETTINGS;
  const aiCanEdit = projectSettings.ai_can_edit_prefix;

  const [draft, setDraft] = useState<{ prefix: TaskBranchPrefixChoice; suffix: string } | null>(null);
  const effective = draft ?? initialBranchParts(taskNumber, usedBranches, projectSettings.default_prefix);
  const prefix = effective.prefix;
  const suffix = effective.suffix;
  const branch = joinTaskBranch(prefix, suffix);

  const [panelOpen, setPanelOpen] = useState(false);
  const [customProviderPicked, setCustomProviderPicked] = useState<ProviderId | null>(null);
  // ［∨］で選んだモデル・推論の深さ（選んだときの AI と組で持つ）
  const [customPick, setCustomPick] = useState<AskPick | null>(null);
  const [instruction, setInstruction] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);

  const askableProviders = askableProvidersOf(statuses);
  const customProvider =
    customProviderPicked !== null && askableProviders.includes(customProviderPicked)
      ? customProviderPicked
      : (onePushProvider ?? askableProviders[0] ?? null);

  const askDefaultState = useAskDefault(onePushProvider);
  const onePushModels = useModels(onePushProvider ?? "claude");
  const onePushLabel = onePushProvider ? askDefaultLabelOf(onePushProvider, askDefaultState, onePushModels) : "";

  // ［∨］の AI が替わったら（自分で選んでいない間は頼むチャットの AI に合わせて替わる）、前の AI で選んだモデル・推論の深さは消す（描く中で直す）
  const kept = keptCustomPick(customPick, customProvider);
  if (kept !== customPick) setCustomPick(kept);
  const customModel = kept?.model ?? null;
  const customModelsState = useModelsState(customProvider ?? "claude");
  const customModels = customModelsState.data ?? [];
  const effectiveCustomEffort = sanitizeCustomEffort(kept?.effort ?? null, customModel, customModels);

  const settingsKey = `${projectSettings.default_prefix ?? ""}|${aiCanEdit ? "1" : "0"}`;
  const requestSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const latestRef = useLatest({ prefix, suffix, settingsKey, usedBranches });

  const setPrefix = (next: TaskBranchPrefixChoice) => {
    mutationSeqRef.current++;
    setSuggestError(null);
    const applied = applyTaskBranchPrefix(prefix, suffix, next);
    setDraft({ prefix: applied.prefix, suffix: applied.suffix });
  };

  const setSuffix = (next: string) => {
    mutationSeqRef.current++;
    setSuggestError(null);
    setDraft({ prefix, suffix: next });
  };

  const onProjectSettingsSaved = (_saved: TaskBranchSettings) => {
    mutationSeqRef.current++;
    setSuggestError(null);
  };

  const pickCustomProvider = (next: ProviderId) => {
    setCustomProviderPicked(next);
    setCustomPick(null);
  };

  const pickCustomModel = (next: string | null) => {
    if (customProvider === null) return;
    setCustomPick({ provider: customProvider, model: next, effort: sanitizeCustomEffort(effectiveCustomEffort, next, customModels) });
  };

  const setCustomEffort = (next: EffortLevel | null) => {
    if (customProvider === null) return;
    setCustomPick({ provider: customProvider, model: customModel, effort: next });
  };

  const runSuggest = (mode: "one_push" | "custom") => {
    const provider = mode === "one_push" ? onePushProvider : customProvider;
    if (provider === null) return;
    const reqId = ++requestSeqRef.current;
    const snap = {
      reqId,
      mut: mutationSeqRef.current,
      prefix,
      suffix,
      settingsKey,
    };
    const canModels = providerCan(provider, "models");
    const note = instruction.trim();
    const body =
      mode === "one_push"
        ? { provider, prefix, ai_can_edit_prefix: aiCanEdit }
        : {
            provider,
            prefix,
            ai_can_edit_prefix: aiCanEdit,
            model: canModels ? customModel : null,
            effort: canModels ? effectiveCustomEffort : null,
            ...(note ? { instruction: note } : {}),
          };

    setSuggesting(true);
    setSuggestError(null);
    void tasksApi("POST /api/projects/:projectId/tasks/:number/branch-name", {
      params: { projectId, number: taskNumber },
      body,
    })
      .then((res) => {
        const cur = latestRef.current;
        if (
          !shouldApplyBranchSuggestion(snap, {
            reqId: requestSeqRef.current,
            mut: mutationSeqRef.current,
            prefix: cur.prefix,
            suffix: cur.suffix,
            settingsKey: cur.settingsKey,
          })
        ) {
          return;
        }
        const applied = applySuggestedBranch(res, cur.usedBranches);
        setDraft({ prefix: applied.prefix, suffix: applied.suffix });
      })
      .catch((e: unknown) => {
        if (requestSeqRef.current !== snap.reqId) return;
        const msg = `ブランチの名前を AI に聞けませんでした（${errorMessage(e)}）`;
        setSuggestError(msg);
        showToast(msg);
      })
      .finally(() => {
        if (requestSeqRef.current === snap.reqId) setSuggesting(false);
      });
  };

  return {
    prefix,
    suffix,
    branch,
    aiCanEdit,
    panelOpen,
    togglePanel: () => setPanelOpen((open) => !open),
    askableProviders,
    canOnePush: onePushProvider !== null,
    canSuggest: onePushProvider !== null || askableProviders.length > 0,
    onePushLabel,
    customProvider,
    customModels,
    loadingCustomModels: customModelsState.loading,
    customModel,
    customEffort: effectiveCustomEffort,
    instruction,
    suggesting,
    suggestError,
    setPrefix,
    setSuffix,
    pickCustomProvider,
    pickCustomModel,
    setCustomEffort,
    setInstruction,
    onProjectSettingsSaved,
    suggestOnePush: () => runSuggest("one_push"),
    suggestCustom: () => runSuggest("custom"),
    reset: () => {
      requestSeqRef.current++;
      setDraft(null);
      setInstruction("");
      setPanelOpen(false);
      setSuggestError(null);
      setSuggesting(false);
    },
  };
}

export type BranchSuggestState = ReturnType<typeof useBranchSuggest>;
