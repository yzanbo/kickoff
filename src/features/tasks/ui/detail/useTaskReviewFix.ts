import { useState } from "react";
import { renderTaskPrompt } from "@shared/tasks/prompts";
import { canStopAfterSteps, isDocsPromptKind, withStepStop, type StartButton } from "@shared/tasks/startButtons";
import type { StartTarget, TaskStartDraft } from "@shared/tasks/startDraft";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { useStalePrompt } from "@/features/tasks/ui/settings/useTaskPrompt";
import { startInChat, startInNewChat } from "./startTask";
import { fixChatWorkplaceNoticeOf, fixTargetOf, fixWorkplaceStateOf } from "./fixWorkplaceModel";
import { chatMoveOf, placedAt, startButtonLabel, startChatsOf, targetOf, taskBranchName } from "./taskStartModel";
import { discardStartDraft } from "./useReturnedDraft";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";

/**
 * 確認の状態の直すボタン（button。［仕様修正開始］・［実装後レビュー指摘を直す］）のポップオーバーの状態と、頼む操作。直すのは直す範囲の ☑ の付いた指摘（selectedIds の数を見せる）。
 * ［実装後レビュー指摘を直す］はレビュー時の作業場所を既定にし、使えない・不明な場合は利用者が修正先を選んでから頼む。［仕様修正開始］は仕様書と設計書だけを直すので、
 * 作業場所を選ばず、新しいチャットは本体で始める。選んだもの（頼む先・作業場所・頼む文・ステップを書いたら止まる）はポップオーバーを閉じても覚え、頼んだら既定に戻す。
 * returned は、取りやめた予約から戻した内容（初めの選びにする。この欄で予約になるのは、作業中の確かめで新しいワークツリーに替えたときだけなので、作業場所はいつも本体）
 */
export function useTaskReviewFix(projectId: number, detail: TaskDetail, button: StartButton, selectedIds: readonly number[], returned: TaskStartDraft | null) {
  const { task } = detail;
  const worktrees = useWorktrees(projectId);
  const prompts = useTaskPrompts(projectId);
  const action = useAction<"fix" | "reset">();
  const [pickedTarget, setPickedTarget] = useState<StartTarget | null>(returned?.target ?? null);
  const [pickedPlace, setPickedPlace] = useState<string | null>(returned && !isDocsPromptKind(button.kind) ? "main" : null);
  const [editedText, setEditedText] = useState<string | null>(returned?.text ?? null);
  const [stop, setStop] = useState(returned?.stop ?? false);

  const isDocs = isDocsPromptKind(button.kind);
  const canStop = canStopAfterSteps(button);
  const chats = startChatsOf(detail.chats);
  const wpState = fixWorkplaceStateOf(detail.reviews, worktrees);
  const target = isDocs ? targetOf(pickedTarget, chats) : fixTargetOf(pickedTarget, chats.map((c) => placedAt(c, chatMoveOf(detail.chat_moves, c.id))), wpState);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  // 作業場所を移す予約があるチャットは、頼んだ文がその後ろに並び、移った先で動く
  const move = chatMoveOf(detail.chat_moves, chat?.id ?? null);
  const busy = chat?.status === "running" || move !== null;
  const ai = useTaskChatAiOptions({ projectId, chat, returned });
  const chatNotice = isDocs || chat === null ? null : fixChatWorkplaceNoticeOf(placedAt(chat, move), wpState);
  const selectedPlace = isDocs ? "main" : (pickedPlace ?? wpState.defaultPath);
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  const initialBranch = taskBranchName(task.number, worktrees?.map((w) => w.branch) ?? []);
  const template = prompts.data?.find((p) => p.kind === button.kind)?.text;
  const text = editedText ?? (template === undefined ? "" : renderTaskPrompt(template, task));
  const stale = useStalePrompt(projectId, button.kind, text, () => setEditedText(null));
  // 作業場所を読み込んでいる間・選んでいない間は頼めない（仕様側は作業場所を使わないので待たない）
  const placeReady = isDocs || (!wpState.loading && !(target === "new" && selectedPlace === null));
  const canSubmit = selectedIds.length > 0 && text.trim() !== "" && placeReady && action.busy === null;

  /** 選んだものを既定に戻す */
  const clear = () => {
    ai.reset();
    setEditedText(null);
    setPickedPlace(null);
    setPickedTarget(null);
    setStop(false);
  };

  /** 用意を取りやめたら、ポップオーバーへ戻す内容 */
  const draftOf = (): TaskStartDraft => ({
    text: editedText,
    stop: canStop && stop,
    target,
    place: isDocs ? null : "current",
    branch: null,
    base: null,
    carry: false,
    provider: target === "new" ? ai.provider : null,
    options: ai.optionsPatch,
  });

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
              { checkBusy: !isDocs && hasGitWorkplace ? { initialBranch } : null, provider: ai.provider, options: ai.optionsPatch, draft: draftOf() },
            )
          : chat !== null && (await startInChat(projectId, task, button, chat, body, { newWorktree: null, worktreePath: null }, { options: ai.optionsPatch }));
      if (!ok) return;
      clear();
      done();
    });
  };

  /** 取りやめた予約から戻した内容を捨てて、既定に戻す */
  const discardReturned = () => {
    void action.run("reset", async () => {
      await discardStartDraft(projectId, task.number, button.kind);
      clear();
    });
  };

  return {
    isDocs,
    chats,
    /** チャットに入っている、作業場所を移す予約 */
    chatMoves: detail.chat_moves,
    /** 取りやめた予約から戻した内容があるか */
    returned: detail.start_drafts[button.kind] !== undefined,
    discardReturned,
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
    submitLabel: action.busy === "fix" ? "始めています…" : startButtonLabel(busy),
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
