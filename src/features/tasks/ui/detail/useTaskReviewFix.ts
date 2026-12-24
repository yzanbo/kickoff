import { useState } from "react";
import { renderTaskPrompt } from "@shared/tasks/prompts";
import { canStopAfterSteps, isDocsPromptKind, withStepStop, type StartButton } from "@shared/tasks/startButtons";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { useStalePrompt } from "@/features/tasks/ui/settings/useTaskPrompt";
import { startInChat, startInNewChat } from "./startTask";
import { fixChatWorkplaceNoticeOf, fixTargetOf, fixWorkplaceStateOf } from "./fixWorkplaceModel";
import { startButtonLabel, startChatsOf, targetOf, taskBranchName, type StartTarget } from "./taskStartModel";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";

/**
 * 確認の状態の直すボタン（button。［仕様修正開始］・［実装後レビュー指摘を直す］）のポップオーバーの状態と、頼む操作。直すのは直す範囲の ☑ の付いた指摘（selectedIds の数を見せる）。
 * ［実装後レビュー指摘を直す］はレビュー時の作業場所を既定にし、使えない・不明な場合は利用者が修正先を選んでから頼む。［仕様修正開始］は仕様書と設計書だけを直すので、
 * 作業場所を選ばず、新しいチャットは本体で始める。選んだもの（頼む先・作業場所・頼む文・ステップを書いたら止まる）はポップオーバーを閉じても覚え、頼んだら既定に戻す
 */
export function useTaskReviewFix(projectId: number, detail: TaskDetail, button: StartButton, selectedIds: readonly number[]) {
  const { task } = detail;
  const worktrees = useWorktrees(projectId);
  const prompts = useTaskPrompts(projectId);
  const action = useAction<"fix">();
  const [pickedTarget, setPickedTarget] = useState<StartTarget | null>(null);
  const [pickedPlace, setPickedPlace] = useState<string | null>(null);
  const [editedText, setEditedText] = useState<string | null>(null);
  const [stop, setStop] = useState(false);

  const isDocs = isDocsPromptKind(button.kind);
  const canStop = canStopAfterSteps(button);
  const chats = startChatsOf(detail.chats);
  const wpState = fixWorkplaceStateOf(detail.reviews, worktrees);
  const target = isDocs ? targetOf(pickedTarget, chats) : fixTargetOf(pickedTarget, chats, wpState);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  const ai = useTaskChatAiOptions({ projectId, chat });
  const chatNotice = isDocs || target === "new" ? null : fixChatWorkplaceNoticeOf(chat, wpState);
  const selectedPlace = isDocs ? "main" : (pickedPlace ?? wpState.defaultPath);
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  const initialBranch = taskBranchName(task.number, worktrees?.map((w) => w.branch) ?? []);
  const template = prompts.data?.find((p) => p.kind === button.kind)?.text;
  const text = editedText ?? (template === undefined ? "" : renderTaskPrompt(template, task));
  const stale = useStalePrompt(projectId, button.kind, text, () => setEditedText(null));
  // 作業場所を読み込んでいる間・選んでいない間は頼めない（仕様側は作業場所を使わないので待たない）
  const placeReady = isDocs || (!wpState.loading && !(target === "new" && selectedPlace === null));
  const canSubmit = selectedIds.length > 0 && text.trim() !== "" && placeReady && action.busy === null;

  /** 頼む（頼んだら選んだものを既定に戻して done を呼ぶ。失敗は error に出し、開いたまま直せるようにする） */
  const submit = (done: () => void) => {
    if (!canSubmit) return;
    const body = withStepStop(text.trim(), canStop && stop);
    void action.run("fix", async () => {
      const ok =
        target === "new"
          ? await startInNewChat(
              projectId,
              task,
              button.kind,
              body,
              { newWorktree: null, worktreePath: selectedPlace && selectedPlace !== "main" ? selectedPlace : null },
              { hasGitWorkplace, initialBranch },
              { ...(isDocs ? { checkBusy: false } : {}), provider: ai.provider, options: ai.optionsPatch },
            )
          : chat !== null && (await startInChat(projectId, task, button, chat, body, { newWorktree: null, worktreePath: null }, { options: ai.optionsPatch }));
      if (!ok) return;
      ai.reset();
      setEditedText(null);
      setPickedPlace(null);
      setPickedTarget(null);
      setStop(false);
      done();
    });
  };

  return {
    isDocs,
    chats,
    wpState,
    target,
    ai,
    /** 既存のチャットを選んだとき、そのチャットの作業場所がレビュー時と違う・不明・使えないことの知らせ（選んだ行のすぐ下に出す） */
    chatNotice,
    selectedPlace,
    text,
    /** 送る文にある、いまの Kickoff にない言葉と［既定に戻す］ */
    stale,
    canStop,
    stop,
    canSubmit,
    starting: action.busy !== null,
    error: action.error ?? prompts.error,
    submitLabel: action.busy !== null ? "始めています…" : startButtonLabel(busy),
    pickTarget: setPickedTarget,
    pickPlace: setPickedPlace,
    setText: setEditedText,
    setStop,
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    submit,
  };
}

export type TaskReviewFixState = ReturnType<typeof useTaskReviewFix>;
