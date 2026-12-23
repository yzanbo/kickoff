import { useState } from "react";
import type { TaskState } from "@shared/chat/chatTask";
import { renderTaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { canStopAfterSteps, isSpecPromptKind, withStepStop, type StartButton } from "@shared/tasks/startButtons";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { workplaceMoveBlock } from "@/features/workplaceMove/ui";
import { useIsCommonProject } from "@/features/projects/ui";
import { useProviders } from "@/features/ai/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { useStalePrompt } from "@/features/tasks/ui/settings/useTaskPrompt";
import { reviewChatCandidatesOf, reviewNewChatWorkplaceOf, reviewPlaceOf, reviewPlanOf, reviewTargetOf, type ReviewChatCandidate } from "./reviewTargetModel";
import { setImplWorkplace, setImplWorkplaceHere, startInChat, startInNewChat } from "./startTask";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";
import {
  branchAskProviderOf,
  placeChoiceOf,
  placeKindOf,
  placeOf,
  startButtonLabel,
  startChatsOf,
  startPlanOf,
  startTaskWorktreeOf,
  targetOf,
  taskWorktreeLabel,
  type StartPlace,
  type StartTarget,
} from "./taskStartModel";
import { useBranchSuggest } from "./useBranchSuggest";

/**
 * 1 件の画面の頼むボタン 1 つ（button）のポップオーバーの状態と、始める操作。state は並べる側が描いている状態（始めている間は始めたときの状態。freeze で止める）。
 * 選んだもの（頼む先・作業場所・ブランチ・頼む文・ステップを書いたら止まる）は、選ぶまでは計算した既定にし、ポップオーバーを閉じても覚える
 * （開き直せば続きから。始めたら既定に戻す）。頼む先を選び直したら、作業場所はそのチャットの既定に戻す。頼む文は頼み方の種類ごとで、
 * ボタンの頼み方が変わったら新しいテンプレートの文に戻す。実装後レビューは、選べない行の［実装の作業場所をここにする］で記録を書き換えられる
 */
export function useTaskStart(projectId: number, detail: TaskDetail, button: StartButton, state: TaskState, freeze: (state: TaskState | null) => void) {
  const { task } = detail;
  const { kind } = button;
  const prompts = useTaskPrompts(projectId);
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<{ target: StartTarget | null; place: StartPlace | null }>({ target: null, place: null });
  const common = useIsCommonProject(projectId);
  const providers = useProviders({ active: true });
  const [edited, setEdited] = useState<{ kind: TaskPromptKind; text: string } | null>(null);
  const [stop, setStop] = useState(false);
  // 実装後レビューで、実装した作業場所を確かめられないときに新しいチャットで選んだ作業場所（reviewPlaceOf の value）
  const [reviewPlace, setReviewPlace] = useState<string | null>(null);
  const action = useAction<"start" | "impl_here">();

  // 実装後レビューは、実装した作業場所のチャット（子・孫も）だけに頼める。ほかは直につないだチャットと新しいチャット
  const isReview = kind === "review";
  // 仕様側は .md だけを読み書きするので、作業場所を選ばず、新しいチャットは本体で、作業中のチャットの確かめもしない
  const isSpec = isSpecPromptKind(kind);
  const canStop = canStopAfterSteps(button);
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
  // 実行するは前に実装したワークツリー、実装後レビュー修正中の［続ける］は、直しを始めたときと同じく、レビューした（なければ実行した）ワークツリーを使う
  const placeKind = placeKindOf(state, kind);
  const taskWorktree = isReview || isSpec ? null : startTaskWorktreeOf(placeKind, detail, worktrees);
  // Git の作業場所があるか（ワークツリーの一覧が空なら、Git のないプロジェクトか共通。一覧を読む前でも、使うワークツリーがあれば選ばせる）
  const hasGitWorkplace = taskWorktree !== null || (worktrees?.length ?? 0) > 0;
  const placeChoice = isSpec ? null : placeChoiceOf(placeKind, hasGitWorkplace, chat, chat ? workplaceMoveBlock(chat) : null, taskWorktree);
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

  const template = prompts.data?.find((p) => p.kind === kind)?.text;
  const text = edited !== null && edited.kind === kind ? edited.text : template === undefined ? "" : renderTaskPrompt(template, task);
  const stale = useStalePrompt(projectId, kind, text, () => setEdited(null));

  // レビューは、確かめられないときに新しいチャットで選んだ作業場所を、頼む前に実装の作業場所として記録する（record）
  const review = reviewWorkplace === null ? null : reviewPlanOf(target, text, reviewWorkplace, reviewPlace);
  const plan = isReview ? (review?.plan ?? null) : startPlanOf(target, place, branch.branch, text, placeChoice);

  /** 始める（始めたら選んだものを既定に戻して done を呼ぶ。確かめでやめたら何もしない。失敗は error に出し、開いたまま直せるようにする） */
  const start = (done: () => void) => {
    if (plan === null || action.busy !== null) return;
    freeze(state);
    setPicked({ target, place });
    // 止まる文は頼む文の欄には入れず、送るときに最後に足す（欄で直した文はそのまま覚えておくため）
    const body = withStepStop(plan.text, canStop && stop);
    const record = review?.record ?? null;
    void action
      .run("start", async () => {
        // 記録したあとで頼めなくても、記録は人が選んだものなので戻さない
        if (record !== null) await setImplWorkplace(projectId, task.number, record);
        const started =
          plan.kind === "new_chat"
            ? await startInNewChat(
                projectId,
                task,
                kind,
                body,
                { branch: plan.branch, worktreePath: plan.worktreePath },
                { hasGitWorkplace, initialBranch: branch.branch },
                { ...(isReview || isSpec ? { checkBusy: false } : {}), confirmWorktree: kind === "execute", provider: ai.provider, options: ai.optionsPatch },
              )
            : chat !== null && (await startInChat(projectId, task, button, chat, body, { branch: plan.branch, worktreePath: plan.worktreePath }, {
                options: ai.optionsPatch,
                ...(taskWorktree === null ? {} : { worktreeLabel: taskWorktreeLabel(taskWorktree) }),
              }));
        if (!started) return;
        setPicked({ target: null, place: null });
        setReviewPlace(null);
        ai.reset();
        branch.reset();
        setEdited(null);
        setStop(false);
        done();
      })
      .then(() => freeze(null));
  };

  /** ［実装の作業場所をここにする］: 確かめてから記録を書き換え、その行を選ぶ（やめたら何もしない。失敗は error に出す） */
  const setImplHere = (item: ReviewChatCandidate) => {
    const workplace = item.implHere;
    if (workplace === null || action.busy !== null) return;
    void action.run("impl_here", async () => {
      if (await setImplWorkplaceHere(projectId, task.number, workplace, item.workplaceLabel)) setPicked({ target: item.chat.id, place: null });
    });
  };

  return {
    projectId,
    common,
    kind,
    chats,
    reviewCandidates,
    reviewWorkplace,
    /** 確かめられないときに新しいチャットで選んでいる作業場所の value（選んでいなければ null） */
    reviewPlace: reviewWorkplace === null ? null : (reviewPlaceOf(reviewWorkplace, reviewPlace)?.value ?? null),
    target,
    busy,
    ai,
    placeChoice,
    place,
    branch,
    text,
    /** 送る文にある、いまの Kickoff にない言葉と［既定に戻す］ */
    stale,
    /** 「ステップを書いたら止まる」のチェックを出すか（移す先がステップ作成のボタンだけ）と、いまの選び */
    canStop,
    stop,
    /** 頼み方をまだ読んでいる（頼む文の欄に、読んでいることを出す） */
    loadingPrompt: template === undefined && prompts.error === undefined,
    promptsError: prompts.error,
    canStart: plan !== null && action.busy === null,
    starting: action.busy === "start",
    /** 始めている・実装の作業場所を書き換えている（確かめのダイアログも）間。外を押してもポップオーバーを閉じず、ほかの操作を押せなくする */
    working: action.busy !== null,
    error: action.error,
    submitLabel: startButtonLabel(busy),
    pickTarget: (next: StartTarget) => setPicked({ target: next, place: null }),
    pickPlace: (next: StartPlace) => setPicked((p) => ({ ...p, place: next })),
    pickReviewPlace: setReviewPlace,
    setImplHere,
    setText: (next: string) => setEdited({ kind, text: next }),
    setStop,
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    start,
  };
}

export type TaskStartState = ReturnType<typeof useTaskStart>;
