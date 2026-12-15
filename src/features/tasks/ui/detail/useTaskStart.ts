import { useState } from "react";
import type { TaskState } from "@shared/chat/chatTask";
import { errorMessage } from "@shared/foundation/errors";
import { unusedBranch } from "@shared/tasks/branches";
import { promptButtonLabel, promptKindOf, renderTaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { showToast } from "@/foundation/ui/kit/toast";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { workplaceMoveBlock } from "@/features/workplaceMove/ui";
import { useProjects } from "@/features/projects/ui";
import { useProviders } from "@/features/ai/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { startInChat, startInNewChat } from "./startTask";
import {
  branchAskProviderOf,
  placeChoiceOf,
  placeOf,
  reviewedWorkplaceOf,
  startButtonLabel,
  startChatsOf,
  startPlanOf,
  startTitleOf,
  targetOf,
  taskBranchName,
  taskWorktreeOf,
  type StartPlace,
  type StartTarget,
} from "./taskStartModel";

/**
 * 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）のポップオーバーの状態と、始める操作。確認待ち・完了・取消は kind が null（ボタンを出さない）。
 * 選んだもの（頼む先・作業場所・ブランチ・頼む文）は、選ぶまでは計算した既定にし、ポップオーバーを閉じても覚える（開き直せば続きから。始めたら既定に戻す）。
 * 頼む先を選び直したら、作業場所はそのチャットの既定に戻す。頼む文は頼み方の種類ごとで、状態が変わったら新しいテンプレートの文に戻す
 */
export function useTaskStart(projectId: number, detail: TaskDetail) {
  const { task } = detail;
  // 始めている間は、始めたときの状態と選びで描く（実行中・レビュー中へ移した・チャットをワークツリーへ移した知らせで「続ける」「いまのまま」に変わり、
  // 閉じる前に中身が入れ替わらないように）
  const [startingState, setStartingState] = useState<TaskState | null>(null);
  const state = startingState ?? task.state;
  const kind = promptKindOf(state);
  const label = promptButtonLabel(state);
  const prompts = useTaskPrompts(projectId);
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<{ target: StartTarget | null; place: StartPlace | null }>({ target: null, place: null });
  const [branchDraft, setBranchDraft] = useState<string | null>(null);
  // ブランチの名前を AI に聞いている間（ボタンを待ちの形にする。ポップオーバーを閉じても答えは欄に入れる）
  const [suggesting, setSuggesting] = useState(false);
  const { projectsById } = useProjects();
  const providers = useProviders({ active: true });
  const [edited, setEdited] = useState<{ kind: TaskPromptKind; text: string } | null>(null);
  const action = useAction<"start">();

  const chats = startChatsOf(detail.chats);
  const target = targetOf(picked.target, chats);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  // Git の作業場所があるか（ワークツリーの一覧が空なら、Git のないプロジェクトか共通）
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  // レビュー・指摘修正を新しいチャットで頼むときは、レビュー済みまたは実行したワークツリーで動かす
  const reviewed = reviewedWorkplaceOf(detail.reviews, worktrees);
  const taskWorktree = kind === "review_fix" && reviewed.kind === "worktree" ? reviewed.worktree : taskWorktreeOf(detail.chats, worktrees);
  const placeChoice = kind === null ? null : placeChoiceOf(kind, hasGitWorkplace, chat, chat ? workplaceMoveBlock(chat) : null, taskWorktree);
  const place = placeOf(picked.place, placeChoice);
  // ワークツリーが使っているブランチ（既定の名前と AI の案は、これと重ならない名前にする）
  const usedBranches = worktrees?.map((w) => w.branch) ?? [];
  const initialBranch = taskBranchName(task.number, usedBranches);
  const branch = branchDraft ?? initialBranch;
  // ブランチの名前を聞く AI（頼む先のチャットの AI・新しいチャットならプロジェクトの AI。名前を聞けない AI なら null でボタンを出さない）
  const askProvider = branchAskProviderOf(chat, projectsById.get(projectId)?.provider, providers.data);

  /** ブランチの名前の案を AI に 1 回だけ聞いて欄に入れる（ワークツリーが使っている名前なら -2・-3。失敗したら欄は変えずに短く知らせる） */
  const suggestBranch = () => {
    if (askProvider === null || suggesting) return;
    setSuggesting(true);
    void tasksApi("POST /api/projects/:projectId/tasks/:number/branch-name", { params: { projectId, number: task.number }, body: { provider: askProvider } })
      .then((r) => setBranchDraft(unusedBranch(r.branch, usedBranches)))
      .catch((e: unknown) => showToast(`ブランチの名前を AI に聞けませんでした（${errorMessage(e)}）`))
      .finally(() => setSuggesting(false));
  };
  const template = kind === null ? undefined : prompts.data?.find((p) => p.kind === kind)?.text;
  const text = edited !== null && edited.kind === kind ? edited.text : template === undefined ? "" : renderTaskPrompt(template, task);
  const plan = kind === null ? null : startPlanOf(target, place, branch, text, placeChoice);

  /** 始める（始めたら選んだものを既定に戻して done を呼ぶ。確かめでやめたら何もしない。失敗は error に出し、開いたまま直せるようにする） */
  const start = (done: () => void) => {
    if (plan === null || action.busy !== null) return;
    setStartingState(task.state);
    setPicked({ target, place });
    void action.run("start", async () => {
      const started =
        plan.kind === "new_chat"
          ? await startInNewChat(projectId, task, plan.text, { branch: plan.branch, worktreePath: plan.worktreePath }, { hasGitWorkplace, initialBranch })
          : chat !== null && (await startInChat(projectId, task, chat, plan.text, plan.branch));
      if (!started) return;
      setPicked({ target: null, place: null });
      setBranchDraft(null);
      setEdited(null);
      done();
    }).then(() => setStartingState(null));
  };

  return {
    kind,
    /** ボタンの名前とポップオーバーの見出し（kind が null なら使わない） */
    label: label ?? "",
    title: startTitleOf(state, label ?? ""),
    chats,
    target,
    busy,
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
    setBranch: (next: string) => setBranchDraft(next),
    /** ブランチの名前を AI に考えてもらえるか（名前を聞けない AI なら出さない） */
    canSuggestBranch: askProvider !== null,
    suggestingBranch: suggesting,
    suggestBranch,
    setText: (next: string) => {
      if (kind !== null) setEdited({ kind, text: next });
    },
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    start,
  };
}

export type TaskStartState = ReturnType<typeof useTaskStart>;
