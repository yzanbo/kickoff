import { useState } from "react";
import type { TaskState } from "@shared/chat/chatTask";
import { renderTaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { canStopAfterSteps, isDocsPromptKind, withStepStop, type StartButton } from "@shared/tasks/startButtons";
import type { StartPlace, StartTarget, TaskStartDraft } from "@shared/tasks/startDraft";
import type { TaskDetail } from "@shared/tasks/types";
import { startsImpl } from "@shared/tasks/waits";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useQuery } from "@/foundation/ui/query";
import { isGoneWorktree } from "@/foundation/ui/workplace/workplace";
import { aliveWorktree, useWorktrees, worktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { useBusyPlaces } from "@/features/chat/ui";
import { workplaceMoveBlock } from "@/features/workplaceMove/ui";
import { useIsCommonProject } from "@/features/projects/ui";
import { useProviders } from "@/features/ai/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { useStalePrompt } from "@/features/tasks/ui/settings/useTaskPrompt";
import { confirmStartWaits } from "@/features/tasks/ui/waits/waitActions";
import { baseChoiceOf, takenBranchesOf } from "./baseChoiceModel";
import { reviewChatCandidatesOf, reviewNewChatWorkplaceOf, reviewPlaceOf, reviewPlanOf, reviewTargetOf, type ReviewChatCandidate } from "./reviewTargetModel";
import { setImplWorkplace, setImplWorkplaceHere, startInChat, startInNewChat } from "./startTask";
import { movesChat } from "./placeNoticeModel";
import {
  awayFromBusy,
  branchAskProviderOf,
  chatMoveOf,
  placeChoiceOf,
  placeKindOf,
  placeOf,
  placedAt,
  startButtonLabel,
  startChatsOf,
  startPlanOf,
  startTaskWorktreeOf,
  targetOf,
} from "./taskStartModel";
import { useBranchSuggest } from "./useBranchSuggest";
import { usePlaceNotice } from "./usePlaceNotice";
import { discardStartDraft } from "./useReturnedDraft";
import { useTaskChatAiOptions } from "./useTaskChatAiOptions";

type Picked = Pick<TaskStartDraft, "target" | "place" | "base" | "carry">;
const NOTHING_PICKED: Picked = { target: null, place: null, base: null, carry: false };

/**
 * 1 件の画面の頼むボタン 1 つ（button）のポップオーバーの状態と、始める操作。state は枠が描いている状態（ポップオーバーを開いている間は、開いたときの状態）。
 * open はポップオーバーを開いているか（元のブランチの一覧と、移す前の確かめは、開いている間だけ読む）。returned は、取りやめた予約から戻した内容（初めの選びにする）。
 * 選んだもの（頼む先・作業場所・ブランチと元・頼む文・ステップを書いたら止まる）は、選ぶまでは計算した既定にし、ポップオーバーを閉じても覚える
 * （開き直せば続きから。始めたら既定に戻す）。頼む先を選び直したら、作業場所と元はそのチャットの既定に戻す。頼む文は頼み方の種類ごとで、
 * ボタンの頼み方が変わったら新しいテンプレートの文に戻す。実装後レビューは、選べない行の［実装の作業場所をここにする］で記録を書き換えられる
 */
export function useTaskStart(projectId: number, detail: TaskDetail, button: StartButton, state: TaskState, open: boolean, returned: TaskStartDraft | null) {
  const { task } = detail;
  const { kind } = button;
  const prompts = useTaskPrompts(projectId);
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<Picked>(returned ?? NOTHING_PICKED);
  const common = useIsCommonProject(projectId);
  const providers = useProviders({ active: true });
  const [edited, setEdited] = useState<{ kind: TaskPromptKind; text: string } | null>(() => (returned?.text == null ? null : { kind, text: returned.text }));
  const [stop, setStop] = useState(returned?.stop ?? false);
  // 実装後レビューで、実装した作業場所を確かめられないときに新しいチャットで選んだ作業場所（reviewPlaceOf の value）
  const [reviewPlace, setReviewPlace] = useState<string | null>(null);
  const action = useAction<"start" | "impl_here" | "reset">();

  // 実装後レビューは、実装した作業場所のチャット（子・孫も）だけに頼める。ほかは直につないだチャットと新しいチャット
  const isReview = kind === "review";
  // 仕様側と設計は文書だけを読み書きするので、作業場所を選ばず、新しいチャットは本体で、作業中のチャットの確かめもしない
  const isDocs = isDocsPromptKind(kind);
  const canStop = canStopAfterSteps(button);
  const chats = isReview ? [] : startChatsOf(detail.chats);
  const reviewCandidates = isReview ? reviewChatCandidatesOf(detail.chats, task.number, detail.impl_workplace, worktrees, detail.chat_moves) : [];
  const reviewWorkplace = isReview ? reviewNewChatWorkplaceOf(detail.impl_workplace, worktrees) : null;
  const target = isReview ? reviewTargetOf(picked.target, reviewCandidates) : targetOf(picked.target, chats);
  const chat =
    target === "new"
      ? null
      : isReview
        ? (reviewCandidates.find((c) => c.chat.id === target)?.chat ?? null)
        : (chats.find((c) => c.id === target) ?? null);
  // 作業場所を移す予約があるチャットは、頼んだ文がその後ろに並び、移った先で動く
  const move = chatMoveOf(detail.chat_moves, chat?.id ?? null);
  const busy = chat?.status === "running" || move !== null;
  const ai = useTaskChatAiOptions({ projectId, chat, returned });
  // 実行するは前に実装したワークツリー、実装後レビュー修正中の［続ける］は、直しを始めたときと同じく、レビューした（なければ実行した）ワークツリーを使う
  const placeKind = placeKindOf(state, kind);
  const taskWorktree = isReview || isDocs ? null : startTaskWorktreeOf(placeKind, detail, worktrees);
  // Git の作業場所があるか（ワークツリーの一覧が空なら、Git のないプロジェクトか共通。一覧を読む前でも、使うワークツリーがあれば選ばせる）
  const hasGitWorkplace = taskWorktree !== null || (worktrees?.length ?? 0) > 0;
  const busyPlaces = useBusyPlaces(projectId);
  const herePath = chat === null ? null : placedAt(chat, move).worktree_path;
  const baseChoice = isDocs ? null : placeChoiceOf(placeKind, hasGitWorkplace, chat, chat ? workplaceMoveBlock(chat) : null, taskWorktree, move);
  const leaves = busyPlaces.action === "worktree" && busyPlaces.namesAt(herePath, chat?.id).length > 0;
  const placeChoice = baseChoice !== null && leaves ? awayFromBusy(baseChoice, taskWorktree) : baseChoice;
  const place = placeOf(picked.place, placeChoice);
  const moves = movesChat(place, chat);
  const placePath = place === "new_worktree" ? undefined : place === "current" ? herePath : (taskWorktree?.path ?? null);
  const notice = usePlaceNotice({ open, shown: placeChoice !== null, place, path: placePath, chat, busy: busyPlaces });
  const carry = picked.carry && notice.carry !== null && !notice.carry.disabled;
  // 元のブランチの一覧と、はじめの元（移すチャットの作業場所のブランチ。新しいチャット・フォルダがもうないチャットなら本体のブランチ）
  // 手元の一覧にないチャットの作業場所は、本当にないかを確かめてから決める（確かめる間は読み込み中になる）
  const chatPlace = chat?.worktree_path ?? null;
  const canMakeWorktree = placeChoice?.options.some((o) => o.place === "new_worktree" && o.blocked === null) === true;
  const bases = useQuery(["useTaskStart.bases", projectId, chatPlace, isGoneWorktree(worktrees, chatPlace)], async () => worktreeSource().bases(projectId, await aliveWorktree(projectId, chatPlace)), { enabled: open && canMakeWorktree });
  const usedBranches = takenBranchesOf(worktrees?.map((w) => w.branch) ?? [], bases.data);
  // ブランチの名前を聞く AI（頼むチャットの AI。新しいチャットなら、欄で選んでいる新しいチャットの AI）
  const askProvider = branchAskProviderOf(chat, ai.provider, providers.data);
  const branch = useBranchSuggest({
    projectId,
    taskNumber: task.number,
    usedBranches,
    onePushProvider: askProvider,
    statuses: providers.data,
    common,
    returned: returned?.branch,
  });

  // 取り直している間は始めさせない（届いたときに、見ていた元と入れ替わることがある）。選んだ元は、頼む先が選んだときのままのときだけ使う
  const base = baseChoiceOf({
    name: branch.branch,
    choices: bases.loading ? undefined : bases.data,
    picked: picked.target === target ? picked.base : null,
    onExisting: chat === null ? "checkout" : "refuse",
  });

  const template = prompts.data?.find((p) => p.kind === kind)?.text;
  const text = edited !== null && edited.kind === kind ? edited.text : template === undefined ? "" : renderTaskPrompt(template, task);
  const stale = useStalePrompt(projectId, kind, text, () => setEdited(null));

  // レビューは、確かめられないときに新しいチャットで選んだ作業場所を、頼む前に実装の作業場所として記録する（record）
  const review = reviewWorkplace === null ? null : reviewPlanOf(target, text, reviewWorkplace, reviewPlace);
  const plan = isReview ? (review?.plan ?? null) : startPlanOf(target, place, base.newWorktree, text, placeChoice);

  /** 選んだものを既定に戻す */
  const clear = () => {
    setPicked(NOTHING_PICKED);
    setReviewPlace(null);
    ai.reset();
    branch.reset();
    setEdited(null);
    setStop(false);
  };

  /** 用意を取りやめたら、ポップオーバーへ戻す内容 */
  const draftOf = (): TaskStartDraft => ({
    text: edited !== null && edited.kind === kind ? edited.text : null,
    stop: canStop && stop,
    target,
    place: placeChoice === null ? null : place,
    branch: place === "new_worktree" ? { prefix: branch.prefix, suffix: branch.suffix } : null,
    base: place === "new_worktree" && picked.target === target ? picked.base : null,
    carry,
    provider: target === "new" ? ai.provider : null,
    options: ai.optionsPatch,
  });

  const canStart = plan !== null && notice.blocked === null && !notice.waiting && action.busy === null;

  /** 始める（始めたら選んだものを既定に戻して done を呼ぶ。確かめでやめたら何もしない。失敗は error に出し、開いたまま直せるようにする） */
  const start = (done: () => void) => {
    if (!canStart) return;
    setPicked((p) => ({ ...p, target, place }));
    // 止まる文は頼む文の欄には入れず、送るときに最後に足す（欄で直した文はそのまま覚えておくため）
    const body = withStepStop(plan.text, canStop && stop);
    const at = { newWorktree: plan.newWorktree, worktreePath: plan.worktreePath };
    const opts = { options: ai.optionsPatch, draft: draftOf() };
    const record = review?.record ?? null;
    void action.run("start", async () => {
      // 完了待ちの確かめは、作業場所の記録より前に聞く（やめたら何も変えない。待ちは止めた枠の材料でなく、いまのもの）
      if (!(await confirmStartWaits(task, state, button.moveTo))) return;
      // 記録したあとで頼めなくても、記録は人が選んだものなので戻さない
      if (record !== null) await setImplWorkplace(projectId, task.number, record);
      // 作業中のほかのチャットは、作業場所の枠があればそこの知らせで見せる。枠のないボタンだけ、本体で始める前にダイアログで聞く
      const asksBusy = !isReview && !isDocs && placeChoice === null && hasGitWorkplace;
      const started =
        plan.kind === "new_chat"
          ? await startInNewChat(projectId, task, kind, body, at, { ...opts, provider: ai.provider, checkBusy: asksBusy ? { initialBranch: branch.branch } : null })
          : chat !== null && (await startInChat(projectId, task, button, chat, body, at, { ...opts, carry }));
      if (!started) return;
      clear();
      done();
    });
  };

  /** 取りやめた予約から戻した内容を捨てて、既定に戻す */
  const discardReturned = () => {
    void action.run("reset", async () => {
      await discardStartDraft(projectId, task.number, kind);
      clear();
    });
  };

  /** ［実装の作業場所をここにする］: 確かめてから記録を書き換え、その行を選ぶ（やめたら何もしない。失敗は error に出す） */
  const setImplHere = (item: ReviewChatCandidate) => {
    const workplace = item.implHere;
    if (workplace === null || action.busy !== null) return;
    void action.run("impl_here", async () => {
      if (await setImplWorkplaceHere(projectId, task.number, workplace, item.workplaceLabel)) setPicked({ ...NOTHING_PICKED, target: item.chat.id });
    });
  };

  return {
    projectId,
    common,
    kind,
    /** 完了待ちの印を出すタスク（実装を新しく始めるボタンのときだけ。ほかは null） */
    waiter: button.moveTo !== null && startsImpl(state, button.moveTo) ? task : null,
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
    /** 選んだ作業場所の知らせ（始められない理由・気をつけること・変更を持っていくか）と、チェックの値 */
    notice,
    carry,
    /** チャットに入っている、作業場所を移す予約 */
    chatMoves: detail.chat_moves,
    /** 取りやめた予約から戻した内容があるか */
    returned: detail.start_drafts[kind] !== undefined,
    branch,
    /** 元のブランチの欄（選ぶと、頼む先もいまのものに決める） */
    base: {
      ...base,
      loading: bases.loading,
      error: bases.error,
      reload: () => void bases.reload(),
      pick: (next: string) => setPicked((p) => ({ ...p, target, base: next })),
    },
    text,
    /** 送る文にある、いまの Kickoff にない言葉と［既定に戻す］ */
    stale,
    /** 「ステップを書いたら止まる」のチェックを出すか（移す先がステップ作成のボタンだけ）と、いまの選び */
    canStop,
    stop,
    /** 頼み方をまだ読んでいる（頼む文の欄に、読んでいることを出す） */
    loadingPrompt: template === undefined && prompts.error === undefined,
    promptsError: prompts.error,
    canStart,
    starting: action.busy === "start",
    /** 始めている・実装の作業場所を書き換えている（確かめのダイアログも）間。外を押してもポップオーバーを閉じず、ほかの操作を押せなくする */
    working: action.busy !== null,
    error: action.error,
    submitLabel: startButtonLabel(busy, moves),
    pickTarget: (next: StartTarget) => setPicked({ ...NOTHING_PICKED, target: next }),
    pickPlace: (next: StartPlace) => setPicked((p) => ({ ...p, place: next })),
    setCarry: (next: boolean) => setPicked((p) => ({ ...p, target, carry: next })),
    discardReturned,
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
