import { useState } from "react";
import { promptKindOf, renderTaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { workplaceMoveBlock } from "@/features/workplaceMove/ui";
import { useTaskPrompts } from "@/features/tasks/ui/stores";
import { startInChat, startInNewChat } from "./startTask";
import { placeChoiceOf, placeOf, startButtonLabel, startChatsOf, startPlanOf, targetOf, taskBranchName, type StartPlace, type StartTarget } from "./taskStartModel";

/**
 * 1 件の画面のボタン（調べる・実行する・続ける）のポップオーバーの状態と、始める操作。完了・取消は kind が null（ボタンを出さない）。
 * 選んだもの（頼む先・作業場所・ブランチ・頼む文）は、選ぶまでは計算した既定にし、ポップオーバーを閉じても覚える（開き直せば続きから。始めたら既定に戻す）。
 * 頼む先を選び直したら、作業場所はそのチャットの既定に戻す。頼む文は頼み方の種類ごとで、状態が変わったら新しいテンプレートの文に戻す
 */
export function useTaskStart(projectId: number, detail: TaskDetail) {
  const { task } = detail;
  // 始めている間は、始めたときの種類と選びで描く（実行中へ移した・チャットをワークツリーへ移した知らせで「続ける」「いまのまま」に変わり、
  // 閉じる前に中身が入れ替わらないように）
  const [startingKind, setStartingKind] = useState<TaskPromptKind | null>(null);
  const kind = startingKind ?? promptKindOf(task.state);
  const prompts = useTaskPrompts(projectId);
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<{ target: StartTarget | null; place: StartPlace | null }>({ target: null, place: null });
  const [branchDraft, setBranchDraft] = useState<string | null>(null);
  const [edited, setEdited] = useState<{ kind: TaskPromptKind; text: string } | null>(null);
  const action = useAction<"start">();

  const chats = startChatsOf(detail.chats);
  const target = targetOf(picked.target, chats);
  const chat = target === "new" ? null : (chats.find((c) => c.id === target) ?? null);
  const busy = chat?.status === "running";
  // Git の作業場所があるか（ワークツリーの一覧が空なら、Git のないプロジェクトか共通）
  const hasGitWorkplace = (worktrees?.length ?? 0) > 0;
  const placeChoice = kind === null ? null : placeChoiceOf(kind, hasGitWorkplace, chat, chat ? workplaceMoveBlock(chat) : null);
  const place = placeOf(picked.place, placeChoice);
  const initialBranch = taskBranchName(task.number, worktrees?.map((w) => w.branch) ?? []);
  const branch = branchDraft ?? initialBranch;
  const template = kind === null ? undefined : prompts.data?.find((p) => p.kind === kind)?.text;
  const text = edited !== null && edited.kind === kind ? edited.text : template === undefined ? "" : renderTaskPrompt(template, task);
  const plan = kind === null ? null : startPlanOf(target, place, branch, text);

  /** 始める（始めたら選んだものを既定に戻して done を呼ぶ。確かめでやめたら何もしない。失敗は error に出し、開いたまま直せるようにする） */
  const start = (done: () => void) => {
    if (plan === null || action.busy !== null) return;
    setStartingKind(kind);
    setPicked({ target, place });
    void action.run("start", async () => {
      const started =
        plan.kind === "new_chat"
          ? await startInNewChat(projectId, task, plan.text, plan.branch, { hasGitWorkplace, initialBranch })
          : chat !== null && (await startInChat(projectId, task, chat, plan.text, plan.branch));
      if (!started) return;
      setPicked({ target: null, place: null });
      setBranchDraft(null);
      setEdited(null);
      done();
    }).then(() => setStartingKind(null));
  };

  return {
    kind,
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
    setText: (next: string) => {
      if (kind !== null) setEdited({ kind, text: next });
    },
    /** 閉じたとき（前の失敗の文を消す。選んだものは覚えておく） */
    closed: () => action.reset(),
    start,
  };
}

export type TaskStartState = ReturnType<typeof useTaskStart>;
