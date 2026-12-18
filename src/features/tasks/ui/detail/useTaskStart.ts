import { useState } from "react";
import type { TaskState } from "@shared/chat/chatTask";
import { promptButtonLabel, promptKindOf, renderTaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { workplaceMoveBlock } from "@/features/workplaceMove/ui";
import { useIsCommonProject } from "@/features/projects/ui";
import { useProviders } from "@/features/ai/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { reviewChatCandidatesOf, reviewNewChatWorkplaceOf, reviewTargetOf } from "./reviewTargetModel";
import { startInChat, startInNewChat } from "./startTask";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";
import {
  branchAskProviderOf,
  placeChoiceOf,
  placeOf,
  startButtonLabel,
  startChatsOf,
  startPlanOf,
  startTaskWorktreeOf,
  startTitleOf,
  targetOf,
  type StartPlace,
  type StartTarget,
} from "./taskStartModel";
import { useBranchSuggest } from "./useBranchSuggest";

/**
 * 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）のポップオーバーの状態と、始める操作。頼むボタンのない状態（実装後レビュー確認・完了・取消など）は kind が null（ボタンを出さない）。
 * 選んだもの（頼む先・作業場所・ブランチ・頼む文）は、選ぶまでは計算した既定にし、ポップオーバーを閉じても覚える（開き直せば続きから。始めたら既定に戻す）。
 * 頼む先を選び直したら、作業場所はそのチャットの既定に戻す。頼む文は頼み方の種類ごとで、状態が変わったら新しいテンプレートの文に戻す
 */
export function useTaskStart(projectId: number, detail: TaskDetail) {
  const { task } = detail;
  // 始めている間は、始めたときの状態と選びで描く（実装中・実装後レビュー中へ移した・チャットをワークツリーへ移した知らせで「続ける」「いまのまま」に変わり、
  // 閉じる前に中身が入れ替わらないように）
  const [startingState, setStartingState] = useState<TaskState | null>(null);
  const state = startingState ?? task.state;
  const kind = promptKindOf(state);
  const label = promptButtonLabel(state);
  const prompts = useTaskPrompts(projectId);
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<{ target: StartTarget | null; place: StartPlace | null }>({ target: null, place: null });
  const common = useIsCommonProject(projectId);
  const providers = useProviders({ active: true });
  const [edited, setEdited] = useState<{ kind: TaskPromptKind; text: string } | null>(null);
  const action = useAction<"start">();

  const isReview = kind === "review";
  const chats = isReview ? [] : startChatsOf(detail.chats);
  const reviewCandidates = isReview ? reviewChatCandidatesOf(detail.chats, task.number, detail.impl_workplace, worktrees) : [];
  const reviewWorkplace = isReview ? reviewNewChatWorkplaceOf(detail.impl_workplace, worktrees) : null;
  const target = isReview ? reviewTargetOf(picked.target, reviewCandidates) : targetOf(picked.target, chats);
  const chat =
    target === "new"
      ? null
      : isReview
        ? (reviewCandidates.find((c) => c.chat.id === target)?.chat ?? null)
        : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  const ai = useTaskChatAiOptions({ projectId, chat });
  // Git の作業場所があるか（ワークツリーの一覧が空なら、Git のないプロジェクトか共通）
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  // 指摘修正を新しいチャットで頼むときは、レビュー済みまたは実行したワークツリーで動かす
  const taskWorktree = kind === null || isReview ? null : startTaskWorktreeOf(kind, detail.reviews, detail.chats, worktrees);
  const placeChoice = kind === null ? null : placeChoiceOf(kind, hasGitWorkplace, chat, chat ? workplaceMoveBlock(chat) : null, taskWorktree);
  const place = placeOf(picked.place, placeChoice);
  // ワークツリーが使っているブランチ（既定の名前と AI の案は、これと重ならない名前にする）
  const usedBranches = worktrees?.map((w) => w.branch) ?? [];
  // ブランチの名前を聞く AI（頼むチャットの AI。新しいチャットなら、欄で選んでいる新しいチャットの AI）
  const askProvider = branchAskProviderOf(chat, ai.provider, providers.data);
  const branch = useBranchSuggest({
    projectId,
    taskNumber: task.number,
    usedBranches,
    onePushProvider: askProvider,
    statuses: providers.data,
    common,
  });

  const template = kind === null ? undefined : prompts.data?.find((p) => p.kind === kind)?.text;
  const text = edited !== null && edited.kind === kind ? edited.text : template === undefined ? "" : renderTaskPrompt(template, task);

  const plan =
    kind === null
      ? null
      : isReview
        ? !reviewWorkplace?.canStart || text.trim() === ""
          ? null
          : target === "new"
            ? { kind: "new_chat" as const, text: text.trim(), branch: null, worktreePath: reviewWorkplace.worktreePath }
            : chat === null
              ? null
              : { kind: "existing" as const, chatId: chat.id, text: text.trim(), branch: null }
        : startPlanOf(target, place, branch.branch, text, placeChoice);

  /** 始める（始めたら選んだものを既定に戻して done を呼ぶ。確かめでやめたら何もしない。失敗は error に出し、開いたまま直せるようにする） */
  const start = (done: () => void) => {
    if (plan === null || action.busy !== null) return;
    setStartingState(task.state);
    setPicked({ target, place });
    void action
      .run("start", async () => {
        const started =
          plan.kind === "new_chat"
            ? await startInNewChat(
                projectId,
                task,
                plan.text,
                { branch: plan.branch, worktreePath: plan.worktreePath },
                { hasGitWorkplace, initialBranch: branch.branch },
                { ...(isReview ? { checkBusy: false } : {}), provider: ai.provider, options: ai.optionsPatch },
              )
            : chat !== null && (await startInChat(projectId, task, chat, plan.text, plan.branch, { options: ai.optionsPatch }));
        if (!started) return;
        setPicked({ target: null, place: null });
        ai.reset();
        branch.reset();
        setEdited(null);
        done();
      })
      .then(() => setStartingState(null));
  };

  return {
    projectId,
    common,
    kind,
    /** ボタンの名前とポップオーバーの見出し（kind が null なら使わない） */
    label: label ?? "",
    title: startTitleOf(state, label ?? ""),
    chats,
    reviewCandidates,
    reviewWorkplace,
    /**
     * どのチャットも選べない（レビューで実装した作業場所を確認できないと、候補のチャットも新しいチャットも選べない）。
     * AI の欄も灰色にする（始められないので、変えても使われない）
     */
    noPickableTarget: isReview && reviewWorkplace?.canStart === false,
    target,
    busy,
    ai,
    placeChoice,
    place,
    branch,
    text,
    /** 頼み方をまだ読んでいる（頼む文の欄に、読んでいることを出す） */
    loadingPrompt: kind !== null && template === undefined && prompts.error === undefined,
    promptsError: prompts.error,
    canStart: plan !== null && action.busy === null,
    starting: action.busy !== null,
    error: action.error,
    submitLabel: startButtonLabel(busy),
    pickTarget: (next: StartTarget) => setPicked({ target: next, place: null }),
    pickPlace: (next: StartPlace) => setPicked((p) => ({ ...p, place: next })),
    setText: (next: string) => {
      if (kind !== null) setEdited({ kind, text: next });
    },
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    start,
  };
}

export type TaskStartState = ReturnType<typeof useTaskStart>;
