import { useState } from "react";
import { renderTaskPrompt } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { startInChat, startInNewChat } from "./startTask";
import { fixChatWorkplaceNoticeOf, fixTargetOf, fixWorkplaceStateOf } from "./taskReviewsModel";
import { startButtonLabel, startChatsOf, taskBranchName, type StartTarget } from "./taskStartModel";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";

/**
 * 実装後レビュー確認で選んだ未対応の指摘を直すポップオーバーの状態と、頼む操作。
 * レビュー時の作業場所を既定にし、使えない・不明な場合は利用者が修正先を選んでから頼む。選んだもの（頼む先・作業場所・頼む文）は
 * ポップオーバーを閉じても覚え、頼んだら既定に戻す
 */
export function useTaskReviewFix(projectId: number, detail: TaskDetail, selectedIds: readonly number[]) {
  const { task } = detail;
  const worktrees = useWorktrees(projectId);
  const prompts = useTaskPrompts(projectId);
  const action = useAction<"fix">();
  const [pickedTarget, setPickedTarget] = useState<StartTarget | null>(null);
  const [pickedPlace, setPickedPlace] = useState<string | null>(null);
  const [editedText, setEditedText] = useState<string | null>(null);

  const chats = startChatsOf(detail.chats);
  const wpState = fixWorkplaceStateOf(detail.reviews, worktrees);
  const target = fixTargetOf(pickedTarget, chats, wpState);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  const ai = useTaskChatAiOptions({ projectId, chat });
  const chatNotice = target === "new" ? null : fixChatWorkplaceNoticeOf(chat, wpState);
  const selectedPlace = pickedPlace ?? wpState.defaultPath;
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  const initialBranch = taskBranchName(task.number, worktrees?.map((w) => w.branch) ?? []);
  const template = prompts.data?.find((p) => p.kind === "review_fix")?.text;
  const text = editedText ?? (template === undefined ? "" : renderTaskPrompt(template, task));
  const needsWorkplaceChoice = target === "new" && selectedPlace === null;
  const canSubmit = selectedIds.length > 0 && text.trim() !== "" && !wpState.loading && !needsWorkplaceChoice && action.busy === null;

  /** 頼む（頼んだら選んだものを既定に戻して done を呼ぶ。失敗は error に出し、開いたまま直せるようにする） */
  const submit = (done: () => void) => {
    if (!canSubmit) return;
    const body = text.trim();
    const ids = [...selectedIds];
    void action.run("fix", async () => {
      const ok =
        target === "new"
          ? await startInNewChat(
              projectId,
              task,
              body,
              { branch: null, worktreePath: selectedPlace && selectedPlace !== "main" ? selectedPlace : null },
              { hasGitWorkplace, initialBranch },
              { fixFindingIds: ids, provider: ai.provider, options: ai.optionsPatch },
            )
          : chat !== null && (await startInChat(projectId, task, chat, body, null, { fixFindingIds: ids, options: ai.optionsPatch }));
      if (!ok) return;
      ai.reset();
      setEditedText(null);
      setPickedPlace(null);
      setPickedTarget(null);
      done();
    });
  };

  return {
    chats,
    wpState,
    target,
    ai,
    /** 既存のチャットを選んだとき、そのチャットの作業場所がレビュー時と違う・不明・使えないことの知らせ（選んだ行のすぐ下に出す） */
    chatNotice,
    selectedPlace,
    text,
    canSubmit,
    starting: action.busy !== null,
    error: action.error ?? prompts.error,
    submitLabel: action.busy !== null ? "始めています…" : startButtonLabel(busy),
    pickTarget: setPickedTarget,
    pickPlace: setPickedPlace,
    setText: setEditedText,
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    submit,
  };
}

export type TaskReviewFixState = ReturnType<typeof useTaskReviewFix>;
