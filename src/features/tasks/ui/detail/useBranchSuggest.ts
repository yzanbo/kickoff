import { useRef, useState } from "react";
import { askPickOptions } from "@shared/ai/askPick";
import type { ProviderStatus } from "@shared/ai/types";
import { errorMessage } from "@shared/foundation/errors";
import type { ProviderId } from "@shared/settings/types";
import {
  applyTaskBranchPrefix,
  DEFAULT_TASK_BRANCH_SETTINGS,
  joinTaskBranch,
  type TaskBranchPrefixChoice,
  type TaskBranchSettings,
} from "@shared/tasks/branches";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { showToast } from "@/foundation/ui/kit/toast";
import { useAskDefault, useAskPick, useModels } from "@/features/ai/ui";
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
  /** 取りやめた予約から戻した名前（なければ null） */
  returned?: { prefix: TaskBranchPrefixChoice; suffix: string } | null;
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
  returned = null,
}: UseBranchSuggestInput) {
  const settingsState = useTaskBranchSettings(common ? undefined : projectId);
  const projectSettings = settingsState.data ?? DEFAULT_TASK_BRANCH_SETTINGS;
  const aiCanEdit = projectSettings.ai_can_edit_prefix;

  const [draft, setDraft] = useState<{ prefix: TaskBranchPrefixChoice; suffix: string } | null>(returned);
  const effective = draft ?? initialBranchParts(taskNumber, usedBranches, projectSettings.default_prefix);
  const prefix = effective.prefix;
  const suffix = effective.suffix;
  const branch = joinTaskBranch(prefix, suffix);

  const [panelOpen, setPanelOpen] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);

  // ［∨］で選ぶ AI・モデル・推論の深さ・指示（自分で選んでいない間は頼むチャットの AI に合わせて替わる）
  const ask = useAskPick({ defaultProvider: onePushProvider, statuses });

  const askDefaultState = useAskDefault(onePushProvider);
  const onePushModels = useModels(onePushProvider ?? "claude");
  const onePushLabel = onePushProvider ? askDefaultLabelOf(onePushProvider, askDefaultState, onePushModels) : "";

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

  const runSuggest = (mode: "one_push" | "custom") => {
    const custom = ask.pick();
    const provider = mode === "one_push" ? onePushProvider : (custom?.provider ?? null);
    if (provider === null) return;
    const reqId = ++requestSeqRef.current;
    const snap = {
      reqId,
      mut: mutationSeqRef.current,
      prefix,
      suffix,
      settingsKey,
    };
    // モデルを選べない AI ではモデル・深さを送らない（null）
    const options = askPickOptions(provider, custom);
    const note = ask.instruction.trim();
    const body =
      mode === "one_push"
        ? { provider, prefix, ai_can_edit_prefix: aiCanEdit }
        : {
            provider,
            prefix,
            ai_can_edit_prefix: aiCanEdit,
            model: options.modelId,
            effort: options.effort,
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
    ask,
    canOnePush: onePushProvider !== null,
    canSuggest: onePushProvider !== null || ask.askableProviders.length > 0,
    onePushLabel,
    suggesting,
    suggestError,
    setPrefix,
    setSuffix,
    onProjectSettingsSaved,
    suggestOnePush: () => runSuggest("one_push"),
    suggestCustom: () => runSuggest("custom"),
    reset: () => {
      requestSeqRef.current++;
      setDraft(null);
      ask.setInstruction("");
      setPanelOpen(false);
      setSuggestError(null);
      setSuggesting(false);
    },
  };
}

export type BranchSuggestState = ReturnType<typeof useBranchSuggest>;
